import { useState } from "react";
import { Gift, Home, Search, Ticket, Trophy, UserRound, Sparkles, Clock3, ArrowRight } from "lucide-react";

type Campaign = {
  id: string;
  title: string;
  subtitle: string;
  prize: string;
  participants: string;
  ends: string;
  accent: string;
};

const campaigns: Campaign[] = [
  { id: "gw-001", title: "Gadget Impian", subtitle: "Kesempatan menang hadiah pilihan", prize: "Smartphone terbaru", participants: "1.284 peserta", ends: "2 hari lagi", accent: "violet" },
  { id: "gw-002", title: "Weekend Treats", subtitle: "Rayakan akhir pekan bersama kami", prize: "Voucher belanja", participants: "856 peserta", ends: "4 hari lagi", accent: "orange" },
  { id: "gw-003", title: "Creator Essentials", subtitle: "Perlengkapan untuk ide tanpa batas", prize: "Creator kit", participants: "642 peserta", ends: "6 hari lagi", accent: "blue" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("Beranda");
  const [selected, setSelected] = useState<Campaign | null>(null);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#/"><span className="brand-mark"><Gift size={20} /></span><span>giveaway<span className="brand-dot">.</span></span></a>
        <button className="avatar" aria-label="Profil"><UserRound size={19} /></button>
      </header>

      <main className="content">
        <section className="welcome">
          <div>
            <span className="eyebrow"><Sparkles size={13} /> GIVEAWAY GRATIS</span>
            <h1>Kesempatan baik<br />dimulai dari sini.</h1>
            <p>Ikuti giveaway pilihan dan dapatkan kesempatan membawa pulang hadiah favoritmu.</p>
          </div>
          <div className="hero-art"><Gift size={66} strokeWidth={1.4} /><span className="spark spark-one">✦</span><span className="spark spark-two">✧</span></div>
        </section>

        <section className="stats-row" aria-label="Ringkasan">
          <div><strong>100%</strong><span>Gratis ikut</span></div>
          <div><strong>Fair draw</strong><span>Pengundian acak</span></div>
          <div><strong>1 akun</strong><span>1 kesempatan</span></div>
        </section>

        <section className="section-heading">
          <div><span className="eyebrow muted">PILIHAN UNTUKMU</span><h2>Giveaway terbaru</h2></div>
          <button className="text-link" onClick={() => setActiveTab("Jelajahi")}>Lihat semua <ArrowRight size={15} /></button>
        </section>

        <div className="campaign-list">
          {campaigns.map((campaign, index) => (
            <button className="campaign-card" key={campaign.id} onClick={() => setSelected(campaign)}>
              <div className={`campaign-art ${campaign.accent}`}><Gift size={34} /><span className="art-number">0{index + 1}</span></div>
              <div className="campaign-info">
                <span className="campaign-status"><span className="status-dot" /> BERLANGSUNG</span>
                <h3>{campaign.title}</h3><p>{campaign.subtitle}</p>
                <div className="campaign-meta"><span><Trophy size={13} /> {campaign.prize}</span><span><Clock3 size={13} /> {campaign.ends}</span></div>
              </div>
              <ArrowRight className="card-arrow" size={18} />
            </button>
          ))}
        </div>

        {selected && <div className="modal-backdrop" role="presentation" onClick={() => setSelected(null)}><section className="detail-modal" role="dialog" aria-modal="true" aria-label="Detail giveaway" onClick={(event) => event.stopPropagation()}><button className="close-button" onClick={() => setSelected(null)}>×</button><span className="eyebrow">DETAIL GIVEAWAY</span><h2>{selected.title}</h2><p>{selected.subtitle}</p><div className="detail-prize"><Gift size={22} /><div><small>HADIAH</small><strong>{selected.prize}</strong></div></div><p className="detail-note">Login atau daftar menggunakan nomor telepon untuk mengikuti giveaway ini. Setiap pengguna hanya dapat mengirim satu entri per campaign.</p><button className="primary-button" onClick={() => { window.location.hash = "/login"; }}>Masuk untuk ikut <ArrowRight size={17} /></button></section></div>}

        <section className="invite-card"><div className="invite-icon"><Ticket size={22} /></div><div><strong>Satu langkah menuju hadiah.</strong><p>Buat akun gratis dan ikuti giveaway favoritmu.</p></div><ArrowRight size={18} /></section>
      </main>

      <nav className="bottom-nav" aria-label="Navigasi utama">
        {[{ label: "Beranda", icon: Home }, { label: "Jelajahi", icon: Search }, { label: "Entri Saya", icon: Ticket }, { label: "Pemenang", icon: Trophy }, { label: "Profil", icon: UserRound }].map(({ label, icon: Icon }) => (
          <button key={label} className={activeTab === label ? "nav-item active" : "nav-item"} onClick={() => setActiveTab(label)}><Icon size={19} strokeWidth={activeTab === label ? 2.5 : 1.8} /><span>{label}</span></button>
        ))}
      </nav>
    </div>
  );
}
