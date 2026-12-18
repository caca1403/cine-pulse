---
title: CinePulse Motor Server
emoji: 🎬
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
---

# CinePulse V4 — Ücretsiz Hugging Face Spaces Motor Sunucusu

- **Cloudflare YOK, Kredi Kartı YOK:** 2 vCPU + 16 GB RAM ücretsiz Docker Space.
- **Kurulum:** Hugging Face → New Space → SDK: `Docker` → bu klasördeki 4 dosyayı yükle.
- **CinePulse bağlantısı:** Uygulama konsolunda veya `.env` dosyasında:
  - `localStorage.setItem('cp_motor_server', 'https://<kullanici>-cinepulse-motor.hf.space')`
  - veya `VITE_MOTOR_SERVER_URL=https://<kullanici>-cinepulse-motor.hf.space`
