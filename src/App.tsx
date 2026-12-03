import { FormEvent, useEffect, useState } from "react";
import { Gift, Home, Search, Ticket, Trophy, UserRound, LogOut, ArrowRight, Clock3 } from "lucide-react";

type User = { phone: string; name: string; role: string };
type Prize = { id: string; campaign_id: string; name: string; description?: string; image_url?: string; quantity: number };
type Campaign = { id: string; title: string; description?: string; image_url?: string; status: string; start_at?: string; end_at?: string; drawn_at?: string; created_at?: string; prizes: Prize[]; entry_count: number };
type Entry = { id: string; created_at: string; givways_campaigns?: { title: string; status: string } };
type PublicEntry = { id: string; campaign_id: string; created_at: string };
type PublicWinner = { id: string; campaign_id: string; prize_id: string; drawn_at: string };
type Winner = { id: string; drawn_at: string; prize_name: string; campaign_title: string };

const base = "https://mvwflakurihhakdrlteg.supabase.co";
const key = "sb_publishable_nGBEVnx4ZFHEe-ne3SzeOw_y3Lpt4nd";
const authUrl = base + "/functions/v1/givways-auth";
const apiUrl = base + "/functions/v1/givways-api";
const drawUrl = base + "/functions/v1/givways-draw";
const publicDataUrl = base + "/functions/v1/givways-public-data";
const SESSION_KEY = "givways_session_v1";
type StoredSession = { phone: string; session_token: string; user: User };
async function call<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", apikey: key }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.message || data.error || "Permintaan gagal.");
  return data as T;
}
async function getPublicTable<T>(table: "givways_campaigns" | "givways_prizes" | "givways_entries" | "givways_winners"): Promise<T[]> {
  const rows: T[] = [];
  let offset = 0;
  while (true) {
    const response = await fetch(`${publicDataUrl}?table=${table}&limit=500&offset=${offset}`, {
      method: "GET",
      headers: { apikey: key },
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Gagal memuat data publik.");
    if (!Array.isArray(result.data)) throw new Error("Format data publik tidak valid.");
    rows.push(...result.data as T[]);
    const nextOffset = result.pagination?.next_offset;
    if (nextOffset === null || nextOffset === undefined) break;
    if (!Number.isInteger(nextOffset) || nextOffset <= offset) throw new Error("Pagination data publik tidak valid.");
    offset = nextOffset;
  }
  return rows;
}
const date = (s?: string) => s ? new Date(s).toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric" }) : "—";
const normalizeLocalPhone = (value: string) => {
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("62")) digits = digits.slice(2);
  digits = digits.replace(/^0+/, "");
  return digits;
};

export default function App() {
  const [tab, setTab] = useState("Beranda");
  const [credentials, setCredentials] = useState<{ phone: string; session_token: string } | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [winners, setWinners] = useState<Winner[]>([]);
  const [selected, setSelected] = useState<Campaign | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [prizeCampaign, setPrizeCampaign] = useState("");
  const [prizeName, setPrizeName] = useState("");
  const [prizeQuantity, setPrizeQuantity] = useState("1");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function refresh(currentCredentials = credentials) {
    const [campaignRows, prizeRows, entryRows, winnerRows] = await Promise.all([
      getPublicTable<Omit<Campaign, "prizes" | "entry_count">>("givways_campaigns"),
      getPublicTable<Prize>("givways_prizes"),
      getPublicTable<PublicEntry>("givways_entries"),
      getPublicTable<PublicWinner>("givways_winners"),
    ]);
    const visibleCampaigns = campaignRows.filter((campaign) => ["active", "scheduled", "completed"].includes(campaign.status));
    const campaignMap = new Map(visibleCampaigns.map((campaign) => [campaign.id, campaign]));
    const prizeMap = new Map(prizeRows.map((prize) => [prize.id, prize]));
    setCampaigns(visibleCampaigns.map((campaign) => ({
      ...campaign,
      prizes: prizeRows.filter((prize) => prize.campaign_id === campaign.id),
      entry_count: entryRows.filter((entry) => entry.campaign_id === campaign.id).length,
    })));
    setWinners(winnerRows
      .filter((winner) => campaignMap.has(winner.campaign_id))
      .map((winner) => ({
        id: winner.id,
        drawn_at: winner.drawn_at,
        prize_name: prizeMap.get(winner.prize_id)?.name ?? "Hadiah",
        campaign_title: campaignMap.get(winner.campaign_id)?.title ?? "Giveaway",
      }))
      .sort((a, b) => new Date(b.drawn_at).getTime() - new Date(a.drawn_at).getTime()));
    if (currentCredentials) {
      try {
        const admin = await call<{
          campaigns: (Omit<Campaign, "prizes" | "entry_count"> & {
            givways_prizes?: Array<Pick<Prize, "id" | "name" | "quantity">>;
          })[];
        }>(
          apiUrl,
          { action: "admin_campaigns", ...currentCredentials },
        );
        setCampaigns(admin.campaigns.map(({ givways_prizes, ...campaign }) => ({
          ...campaign,
          prizes: givways_prizes
            ? givways_prizes.map((prize) => ({ ...prize, campaign_id: campaign.id }))
            : prizeRows.filter((prize) => prize.campaign_id === campaign.id),
          entry_count: entryRows.filter((entry) => entry.campaign_id === campaign.id).length,
        })));
      } catch {
        // Regular users keep the public campaign list.
      }
      const personal = await call<{ entries: Entry[] }>(apiUrl, { action: "my_entries", ...currentCredentials });
      setEntries(personal.entries);
    } else {
      setEntries([]);
    }
  }

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = localStorage.getItem(SESSION_KEY);
        if (stored) {
          try {
            const session = JSON.parse(stored) as StoredSession;
            if (!session.phone || !session.session_token || !session.user) throw new Error("INVALID_SESSION");
            await call<{ entries: Entry[] }>(apiUrl, {
              action: "my_entries",
              phone: session.phone,
              session_token: session.session_token,
            });
            if (active) {
              const current = { phone: session.phone, session_token: session.session_token };
              setCredentials(current);
              setUser(session.user);
              await refresh(current);
            }
          } catch {
            localStorage.removeItem(SESSION_KEY);
            if (active) await refresh(null);
          }
        } else {
          await refresh(null);
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Gagal memuat aplikasi.");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  async function authenticate(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const loginCredentials = { phone: "+62" + phone, password };
      const result = await call<{ user: User; session_token: string }>(authUrl, { action: mode, ...loginCredentials, ...(mode === "register" ? { name } : {}) });
      const session = { phone: result.user.phone, session_token: result.session_token };
      setCredentials(session); setUser(result.user);
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, user: result.user } satisfies StoredSession));
      await refresh(session); setTab("Beranda"); setPassword(""); setMessage("Berhasil masuk.");
    } catch (e) { setError(e instanceof Error ? e.message : "Autentikasi gagal."); }
    finally { setBusy(false); }
  }

  async function logout() {
    setBusy(true);
    try { if (credentials) await call<{ success: boolean }>(authUrl, { action: "logout", ...credentials }); }
    catch { /* Clear local session even if offline. */ }
    localStorage.removeItem(SESSION_KEY);
    setCredentials(null); setUser(null); setEntries([]); setTab("Beranda"); setBusy(false);
  }

  async function join(c: Campaign) {
    if (!credentials) { setSelected(null); setTab("Profil"); setMessage("Masuk terlebih dahulu untuk ikut giveaway."); return; }
    setBusy(true); setError("");
    try { await call(apiUrl, { action: "join", campaign_id: c.id, ...credentials }); await refresh(); setSelected(null); setTab("Entri Saya"); setMessage("Berhasil mengikuti giveaway."); }
    catch (e) { setError(e instanceof Error ? e.message : "Gagal mengikuti giveaway."); }
    finally { setBusy(false); }
  }

  async function saveCampaign(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await call(apiUrl, { action: "admin_campaign_save", title, description, status: "draft", ...credentials }); setTitle(""); setDescription(""); await refresh(); setMessage("Campaign berhasil dibuat."); }
    catch (e) { setError(e instanceof Error ? e.message : "Gagal menyimpan campaign."); }
    finally { setBusy(false); }
  }

  async function savePrize(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await call(apiUrl, { action: "admin_prize_save", campaign_id: prizeCampaign, name: prizeName, quantity: Number(prizeQuantity), ...credentials }); setPrizeName(""); await refresh(); setMessage("Hadiah berhasil disimpan."); }
    catch (e) { setError(e instanceof Error ? e.message : "Gagal menyimpan hadiah."); }
    finally { setBusy(false); }
  }

  async function changeStatus(c: Campaign, status: string) {
    setBusy(true); setError("");
    try { await call(apiUrl, { action: "admin_campaign_status", campaign_id: c.id, status, ...credentials }); await refresh(); setMessage("Status campaign diperbarui."); }
    catch (e) { setError(e instanceof Error ? e.message : "Gagal memperbarui status."); }
    finally { setBusy(false); }
  }

  async function draw(c: Campaign) {
    setBusy(true); setError("");
    try { await call(drawUrl, { campaign_id: c.id, ...credentials }); await refresh(); setMessage("Pengundian selesai."); }
    catch (e) { setError(e instanceof Error ? e.message : "Pengundian gagal."); }
    finally { setBusy(false); }
  }

  return <div className="app-shell">
    <header className="topbar"><a className="brand" href="#/"><span className="brand-mark"><Gift size={20}/></span><span>giveaway<span className="brand-dot">.</span></span></a>{user ? <button className="avatar" onClick={logout} aria-label="Keluar"><LogOut size={18}/></button> : <button className="avatar" onClick={() => setTab("Profil")} aria-label="Profil"><UserRound size={19}/></button>}</header>
    <main className="content">
      {error && <p className="feedback error" role="alert">{error}<button onClick={() => setError("")}>×</button></p>}
      {message && <p className="feedback success" role="status">{message}<button onClick={() => setMessage("")}>×</button></p>}
      {(tab === "Beranda" || tab === "Jelajahi") && <><section className="welcome"><div><span className="eyebrow">✦ GIVEAWAY GRATIS</span><h1>Kesempatan baik<br/>dimulai dari sini.</h1><p>Ikuti giveaway pilihan dan dapatkan kesempatan membawa pulang hadiah favoritmu.</p></div><div className="hero-art"><Gift size={66}/></div></section><section className="stats-row"><div><strong>100%</strong><span>Gratis ikut</span></div><div><strong>Fair draw</strong><span>Pengundian acak</span></div><div><strong>1 akun</strong><span>1 kesempatan</span></div></section><section className="section-heading"><div><span className="eyebrow muted">PILIHAN UNTUKMU</span><h2>{tab === "Beranda" ? "Giveaway terbaru" : "Jelajahi giveaway"}</h2></div><button className="text-link" onClick={() => setTab("Jelajahi")}>Lihat semua <ArrowRight size={15}/></button></section></>}
      {loading ? <div className="empty-state">Memuat…</div> : (tab === "Beranda" || tab === "Jelajahi") && <div className="campaign-list">{campaigns.map((c,i)=><button className="campaign-card" key={c.id} onClick={()=>setSelected(c)}><div className={`campaign-art ${["violet","orange","blue"][i%3]}`}><Gift size={34}/></div><div className="campaign-info"><span className="campaign-status"><span className="status-dot"/> {c.status.toUpperCase()}</span><h3>{c.title}</h3><p>{c.description || "Ikuti kesempatan memenangkan hadiah menarik."}</p><div className="campaign-meta"><span><Trophy size={13}/> {c.prizes.length} hadiah</span><span><Ticket size={13}/> {c.entry_count} peserta</span><span><Clock3 size={13}/> {date(c.end_at)}</span></div></div><ArrowRight className="card-arrow" size={18}/></button>)}{campaigns.length===0 && <div className="empty-state">Belum ada giveaway yang tersedia.</div>}</div>}
      {tab === "Entri Saya" && <><h2>Entri saya</h2>{!user ? <div className="empty-state">Masuk untuk melihat riwayat keikutsertaan.</div> : entries.length ? entries.map(e=><article className="history-card" key={e.id}><Ticket/><div><strong>{e.givways_campaigns?.title || "Giveaway"}</strong><p>Diikuti {date(e.created_at)}</p></div></article>) : <div className="empty-state">Kamu belum mengikuti giveaway.</div>}</>}
      {tab === "Pemenang" && <><h2>Daftar pemenang</h2>{winners.length ? winners.map(w=><article className="history-card" key={w.id}><Trophy/><div><strong>{w.prize_name}</strong><p>{w.campaign_title} · {date(w.drawn_at)}</p></div></article>) : <div className="empty-state">Belum ada pemenang yang diumumkan.</div>}</>}
      {tab === "Profil" && !user && <section className="auth-card"><span className="eyebrow muted">AKUN GIVEAWAY</span><h2>{mode === "login" ? "Selamat datang kembali" : "Buat akun gratis"}</h2><p>Masuk menggunakan nomor telepon dan password.</p><form onSubmit={authenticate}>{mode === "register" && <label>Nama lengkap<input value={name} onChange={e=>setName(e.target.value)} minLength={2} maxLength={80} required/></label>}<label>Nomor telepon<div className="phone-input"><span className="phone-prefix">+62</span><input type="tel" inputMode="numeric" autoComplete="tel-national" value={phone} onChange={e=>setPhone(normalizeLocalPhone(e.target.value))} placeholder="812xxxxxxxx" maxLength={15} required aria-label="Nomor telepon tanpa kode negara"/></div></label><label>Password<input type="password" value={password} onChange={e=>setPassword(e.target.value)} minLength={10} maxLength={72} required/></label><button className="primary-button" disabled={busy}>{busy ? "Memproses…" : mode === "login" ? "Masuk" : "Daftar"} <ArrowRight size={17}/></button></form><button className="text-link" onClick={()=>setMode(mode==="login"?"register":"login")}>{mode==="login"?"Belum punya akun? Daftar":"Sudah punya akun? Masuk"}</button></section>}
      {tab === "Profil" && user && <section className="profile-card"><div className="profile-avatar"><UserRound size={26}/></div><h2>{user.name}</h2><p>{user.phone}</p><span className="role-pill">{user.role === "admin" ? "Administrator" : "Pengguna"}</span><button className="primary-button" onClick={logout}>Keluar <LogOut size={16}/></button></section>}
      {tab === "Profil" && user?.role === "admin" && <section className="admin-card"><h2>Kelola campaign</h2><form onSubmit={saveCampaign}><label>Nama campaign<input value={title} onChange={e=>setTitle(e.target.value)} minLength={2} maxLength={160} required/></label><label>Deskripsi<textarea value={description} onChange={e=>setDescription(e.target.value)} rows={3}/></label><button className="primary-button" disabled={busy}>Buat campaign</button></form><form onSubmit={savePrize}><label>Campaign hadiah<select value={prizeCampaign} onChange={e=>setPrizeCampaign(e.target.value)} required><option value="">Pilih campaign</option>{campaigns.map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label><label>Nama hadiah<input value={prizeName} onChange={e=>setPrizeName(e.target.value)} required maxLength={160}/></label><label>Jumlah hadiah<input type="number" min="1" max="10000" value={prizeQuantity} onChange={e=>setPrizeQuantity(e.target.value)} required/></label><button className="primary-button" disabled={busy}>Tambah hadiah</button></form>{campaigns.map(c=><div className="admin-row" key={c.id}><strong>{c.title} · {c.status}</strong><div>{c.status==="draft" && <button onClick={()=>changeStatus(c,"active")} disabled={busy}>Aktifkan</button>}{c.status==="active" && <button onClick={()=>changeStatus(c,"completed")} disabled={busy}>Tutup campaign</button>}{c.status==="completed" && !("drawn_at" in c && c.drawn_at) && <button onClick={()=>draw(c)} disabled={busy}>Undi</button>}</div></div>)}</section>}
    </main>
    {selected && <div className="modal-backdrop" onClick={()=>setSelected(null)}><section className="detail-modal" role="dialog" aria-modal="true" onClick={e=>e.stopPropagation()}><button className="close-button" onClick={()=>setSelected(null)}>×</button><span className="eyebrow">DETAIL GIVEAWAY</span><h2>{selected.title}</h2><p>{selected.description}</p><div className="detail-prize"><Gift size={22}/><div><small>HADIAH</small><strong>{selected.prizes.map(p=>p.name+" ×"+p.quantity).join(", ") || "Hadiah giveaway"}</strong></div></div><p className="detail-note">Berakhir: {date(selected.end_at)} · {selected.entry_count} peserta. Satu akun hanya dapat mengirim satu entri.</p><button className="primary-button" onClick={()=>join(selected)} disabled={busy}>{user ? "Ikuti giveaway" : "Masuk untuk ikut"} <ArrowRight size={17}/></button></section></div>}
    <nav className="bottom-nav">{[{label:"Beranda",icon:Home},{label:"Jelajahi",icon:Search},{label:"Entri Saya",icon:Ticket},{label:"Pemenang",icon:Trophy},{label:"Profil",icon:UserRound}].map(({label,icon:Icon})=><button key={label} className={tab===label?"nav-item active":"nav-item"} onClick={()=>setTab(label)}><Icon size={19}/><span>{label}</span></button>)}</nav>
  </div>;
}
