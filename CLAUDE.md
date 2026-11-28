# CLAUDE.md — Solofy çalışma kuralları

Bu dosya her oturumda geçerlidir. PLAN.md ile birlikte okunur. Kurallar pazarlığa açık değildir.

## Proje

**Solofy** — Solana program'ları için çoklu, stake'li, bağımsız verifier'larla source-to-bytecode doğrulama katmanı.
Dev3pack Global Hackathon (27–29 Kasım 2026) için yapılıyor. Ağ: **sadece Solana devnet**.

**Hedef track'ler:** Best App Overall on Solana (ana) + Best Agentic App on Solana (opt-in, STEP 10B). Qualification şartları PLAN.md'nin başındadır, her step bu şartlara aykırı düşmemelidir.

**Plan revizyonları:** PLAN.md güncellenirse (başlıkta "Rev." notu) yeni oturumda önce değişen kısımları oku. Tamamlanmış bir step'i etkileyen bir değişiklik varsa kod yazmadan önce kullanıcıya bildir.

## İş akışı (her step için zorunlu)

1. Kullanıcı "STEP N" der. Sadece **o step** üzerinde çalış. Sonraki step'e kendiliğinden geçme.
2. Kod yazmadan önce step için **kısa bir uygulama planı** sun: dosyalar, yaklaşım, riskler. Plan 15 satırı geçmesin.
3. Kullanıcı **"onay"** demeden kod yazma.
4. Uygula. Step'in "Kabul kriterleri" listesindeki her maddeyi **gerçekten çalıştırarak** doğrula.
5. `docs/build-log.md` dosyasına step raporunu ekle (format aşağıda).
6. `step-N: <kısa özet>` mesajıyla commit at. Push'u yalnızca kullanıcı isterse yap.
7. Kullanıcıya rapor ver ve **dur**.

Bir kabul kriteri karşılanamıyorsa step'i "done" sayma. Ne denendiğini, neyin başarısız olduğunu ve önerini yaz, sonra dur.

## Kanıt kuralı

- "Çalışıyor" iddiası ancak kanıtla geçerlidir: çalıştırılan komut + çıktısının ilgili kısmı, ya da devnet tx signature / account adresi.
- Mockup, sahte veri ya da hardcode edilmiş sonuç "çalışıyor" sayılmaz. Demo verisi gerekiyorsa gerçek devnet'ten gelir.
- Test sayısı rapora yazılır (`N passed`).

## build-log formatı

```
## STEP N — <başlık>
- Tarih/saat (UTC+3): <başlangıç> → <bitiş>
- Faz: pre-hackathon | hackathon
- Yapılanlar: …
- Kanıt: komutlar / tx signature'ları / test sonuçları
- Sabitlenen versiyonlar: …
- Açık kalanlar / bilinen sınırlar: …
```

`Faz` alanı zorunludur. Hackathon kuralı README'de neyin hackathon öncesi, neyin sırasında yapıldığının şeffaf olmasını istiyor. 27 Kasım 2026 00:00 (UTC+3) öncesi = `pre-hackathon`.

## Kaynak ve özgünlük kuralları

- Sorofy (Stellar) ve Arkify (Arkiv) bu fikrin önceki projeleridir. **Kodlarını kopyalama, oradan dosya taşıma.** Yalnızca fikir/konsept devralınır. Her satır bu repoda yeniden yazılır.
- Open-source kütüphaneler serbest. Yeni bir dependency eklerken nedenini build-log'a tek satırla yaz.
- Proje open source'tur (MIT). LICENSE dosyası STEP 1'de eklenir.

## Teknik kurallar

- **Network:** devnet. Mainnet'e asla deploy, asla tx yok. RPC URL tek bir env değişkeninden gelir (`SOLANA_RPC_URL`).
- **Keypair'ler:** `keys/` altında, `.gitignore`'da. Hiçbir keypair, secret ya da `.env` commit edilmez. `.env.example` commit edilir.
- **Versiyonlar:** Anchor = AVM ile kurulan **en güncel stable 1.x** (2.0 RC kullanılmaz). Solana CLI = o Anchor sürümünün önerdiği sürüm. `solana-verify` = en güncel tagged release. Hepsi STEP 0'da sabitlenip build-log'a yazılır. Sonra değiştirilmez.
- **On-chain kod:** Anchor (Rust). Her instruction için en az bir başarılı ve en az bir başarısız-yol testi.
- **Off-chain kod:** TypeScript, pnpm workspace, strict mode. Program client'ı Anchor IDL'den üretilir. Elle discriminator yazılmaz (gate crate hariç, orada gerekçesi yazılır).
- **Hash kuralı:** Program hash'i her zaman `solana-verify get-program-hash` çıktısıyla birebir aynı olmalıdır. Bu CLI test oracle'ıdır. Kendi implementasyonun bununla karşılaştırılarak test edilir.
- **AI (STEP 10B):** LLM yalnızca açıklama üretir. Verdict, risk_level ve flag'ler her zaman deterministik koddan gelir, LLM çıktısıyla asla değişmez. LLM'e giden on-chain veri, diff ve repo içeriği güvenilmeyen veridir. Prompt'ta bu böyle işaretlenir, çıktı JSON şemasıyla doğrulanır. `ANTHROPIC_API_KEY` yalnızca server tarafında (Vercel function env) bulunur. Client bundle'a, loglara ve commit'e girmez. Claude Code key'i kendisi yazmaz, girişi kullanıcı yapar. LLM çalışmadığında sahte/şablon özet gösterilmez, `ai_unavailable` gösterilir.
- **Güvenlik:** Verifier node güvenilmeyen kod build eder. Demo'da yalnızca `VERIFIER_REPO_ALLOWLIST` içindeki repo'lar build edilir. Allowlist dışı istek `skipped` olarak loglanır.
- Kod, yorumlar, README, commit mesajları **İngilizce**. Kullanıcıyla sohbet **Türkçe**. Teknik terimler Türkçeye çevrilmez (stack, register, account, instruction…).

## Yapma listesi

- Kapsam genişletme. PLAN.md'de olmayan özellik ekleme. Fikrin varsa rapora "öneri" olarak yaz.
- Testi geçirmek için testi zayıflatma veya assertion silme.
- Hata yutan `catch {}` / `unwrap_or_default` ile sorunu gizleme.
- Kullanıcıya sormadan dosya/branch silme, force push.
