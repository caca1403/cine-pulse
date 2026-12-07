/* ==========================================================================
   CinePulse — SAĞLAYICI ROTA TABLOSU (Cloudflare Worker / Vercel Functions)
   --------------------------------------------------------------------------
   OTOMATİK ÜRETİLMİŞTİR — ELLE DÜZENLEMEYİN.
   Tek doğruluk kaynağı: android/app/src/main/assets/native-routes.json
   Yenilemek için: node scripts/native-routes-sync.mjs
   Neden JS kopyası? Cloudflare Worker Node 22 kullanırken CI/test Node 20'de
   çalışıyor; ESM JSON import-attributes Node 20'de parse edilemiyor. Kopyanın
   bayatlamasını tests/cf-saglayici-rotalari.test.mjs engeller (deep-equal).
   ========================================================================== */
export const ROTA_TABLOSU = {
  "slc": {
    "base": "https://selcukflix.app",
    "referer": "https://selcukflix.app/",
    "headers": {
      "Origin": "https://selcukflix.app"
    }
  },
  "fhdf": {
    "base": "https://www.fullhdfilmizlesene.now",
    "referer": "https://www.fullhdfilmizlesene.now/",
    "headers": {}
  },
  "hdfc": {
    "base": "https://www.hdfilmcehennemi.nl",
    "referer": "https://www.hdfilmcehennemi.nl/",
    "headers": {
      "Origin": "https://www.hdfilmcehennemi.nl"
    }
  },
  "fin": {
    "base": "https://filmizle.now",
    "referer": "https://filmizle.now/",
    "headers": {
      "Origin": "https://filmizle.now"
    }
  },
  "vidmixi": {
    "base": "https://vidmixi.com",
    "referer": "https://filmizle.now/",
    "headers": {}
  },
  "szd": {
    "base": "https://sezonlukdizi.cc",
    "referer": "https://sezonlukdizi.cc/",
    "headers": {
      "Origin": "https://sezonlukdizi.cc",
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
    }
  },
  "dbl": {
    "base": "https://dizibal.org/api",
    "referer": "https://dizibal.org/",
    "headers": {}
  },
  "rtv": {
    "base": "https://a.prectv70.lol/api",
    "referer": "https://a.prectv70.lol/",
    "headers": {
      "User-Agent": "okhttp/4.12.0"
    }
  },
  "dzp": {
    "base": "https://dizipal2140.com",
    "referer": "https://dizipal2140.com/",
    "headers": {}
  },
  "flz": {
    "base": "https://filmizlech.com",
    "referer": "https://filmizlech.com/",
    "headers": {}
  },
  "snx": {
    "base": "https://ydfvfdizipanel.ru/public/api",
    "referer": "https://ydfvfdizipanel.ru/public/",
    "headers": {
      "hash256": "711bff4afeb47f07ab08a0b07e85d3835e739295e8a6361db77eebd93d96306b",
      "signature": "3082058830820370a00302010202145bbfbba9791db758ad12295636e094ab4b07dc24300d06092a864886f70d01010b05003074310b3009060355040613025553311330110603550408130a43616c69666f726e6961311630140603550407130d4d6f756e7461696e205669657731143012060355040a130b476f6f676c6520496e632e3110300e060355040b1307416e64726f69643110300e06035504031307416e64726f69643020170d3231313231353232303433335a180f32303531313231353232303433335a3074310b3009060355040613025553311330110603550408130a43616c69666f726e6961311630140603550407130d4d6f756e7461696e205669657731143012060355040a130b476f6f676c6520496e632e3110300e060355040b1307416e64726f69643110300e06035504031307416e64726f696430820222300d06092a864886f70d01010105000382020f003082020a0282020100a5106a24bb3f9c0aaf3a2b228f794b5eaf1757ba758b19736a39d1bdc73fc983a7237b8d5ca5156cfa999c1dab3418bbc2be0920e0ee001c8aa4812d1dae75d080f09e91e0abda83ff9a76e8384a4429f4849248069a59505b12ac2c14ba2e4d1a13afcdaf54e508697ff928a9f738e6f4a6fc27409c55329eb149b5ff89c5a2d7c06bf9e62086f955cad17d7be2623ee9d5ec56068eadc23cb0965a13ff97d49fe10ef41afc6eeca36b4ace9582097faff89f590bc831cdb3a69eec5d15b67c3f2cad49e37ed053733e3d2d400c47755b932bdbe15d749fd6ad1dce30ba5e66094dfb6ee6f64cafb807e11b19a990c5d078c6d6701cda0bdeb21e99404ff166074f4c89b04c418f4e7940db5c78647c475bcfb85d4c4e836ee7d7c1d53e9e736b5d96d4b4d8b98209064b729ac6a682d55a6a930e518d849898bb28329ca0aaa133b5e5270a9d5940cac6af4802a57fd971efda91abb602882dd6aa6ce2b236b57b52ee2481498f0cacbcc2c36c238bc84becad7eaaf1125b9a1ca9ded6c79f3f283a52050377809b2a9995d66e1636b0ed426fdd8685c47cb18e82077f4aefcc07887e1dc58b4d64be1632f0e7b4625da6f40c65a8512a6454a4b96963e7f876136e6c0069a519a79ad632078ed965aa12482458060c030ed50db706d854f88cb004630b49285d8af8b471ff8f6070687826412287b50049bcb7d1b6b62ef90203010001a310300e300c0603551d13040530030101ff300d06092a864886f70d01010b0500038202010051c0b7bd793181dc29ca777d3773f928a366c8469ecf2fa3cfb076e8831970d19bb2b96e44e8ccc647cf0696bb824ac61c23d958525d283cab26037b04d58aa79bf92192db843adf5c26a980f081d2f0e14f759fc5ff4c5bb3dce0860299bfe7b349a8155a2efaf731ba25ce796a80c1442c7bf80f8c1a7912ff0b6f6592264315337251a846460194fa594f81f38f9e5233a63201e931ad9cab5bf119f24025613f307194eaa6eb39a83f3c05a49ba34455b1aff7c6839bbb657d9392ffdf397432af6e56ba9534a8b07d7060fe09691c6cf07cb5324f67b3cc0871a8c621d81fe71d71085c55206a4f57e25f774fd4b979b299e8bb076b50fca42fa57da2d519fd35a4a7c0137babaed4345f8031b63b6a71f5e8268f709d658ccd7c2a58849379d25bfa598c3f4a2c3d9b7d89285fefeb7f0ec65137d38b08ce432a15688b624a179e6a4a505ebc3bcdfbc4d4330508ee2d8d0f016924dcec21a6838ef7d834c6f43bde4a5201ed0b3bb4e9bd377b470e36bcf5bc3d56169dbd8e39567aa7dce4d1a8a8a54a5e1aa6fb1a8aab0062669a966f96e15ccce6fe12ea5e6a8b8c8823bdc94988ca39759fd1cc8fd8ae5c3d74db50b174cf7d77655016c075c91d439ed01cc0a9f695c99fad3b5495fb6cb1e01a5fa020cc6022a85c07ec55f9eba89719f86e49d34ab5bd208c5f70cced2b7b7963c014f8404432979b506de29e",
      "User-Agent": "EasyPlex (Android 14; SM-A546B; Samsung Galaxy A54 5G; tr)",
      "Accept": "application/json"
    }
  },
  "dzy": {
    "base": "https://www.diziyou.one",
    "referer": "https://www.diziyou.one/",
    "headers": {
      "Origin": "https://www.diziyou.one",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    }
  },
  "fex": {
    "base": "https://filmekseni.vip",
    "referer": "https://filmekseni.vip/",
    "headers": {
      "Origin": "https://filmekseni.vip"
    }
  },
  "dzl": {
    "base": "https://dizilla.now",
    "referer": "https://dizilla.now/",
    "headers": {
      "Origin": "https://dizilla.now"
    }
  },
  "hdi": {
    "base": "https://www.hdfilmizle.vip",
    "referer": "https://www.hdfilmizle.vip/",
    "headers": {
      "Origin": "https://www.hdfilmizle.vip"
    }
  },
  "jet": {
    "base": "https://jetfilmizle.app",
    "mirrors": [
      "https://jetfilmizle.now"
    ],
    "referer": "https://jetfilmizle.app/",
    "headers": {
      "Origin": "https://jetfilmizle.app",
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
    }
  },
  "ddz": {
    "base": "https://dramadizilerim1.com",
    "mirrors": [
      "https://dramadizilerim.com"
    ],
    "referer": "https://dramadizilerim1.com/",
    "headers": {
      "Origin": "https://dramadizilerim1.com"
    }
  },
  "sz": {
    "base": "https://shortizle.net",
    "referer": "https://shortizle.net/",
    "headers": {
      "Origin": "https://shortizle.net"
    }
  },
  "diz": {
    "base": "https://dramaizlesene.com",
    "referer": "https://dramaizlesene.com/",
    "headers": {
      "Origin": "https://dramaizlesene.com"
    }
  },
  "dml": {
    "base": "https://dramalar.com",
    "referer": "https://dramalar.com/",
    "headers": {
      "Origin": "https://dramalar.com"
    }
  },
  "dzs": {
    "base": "https://dizisol.com/api",
    "referer": "https://dizisol.com/",
    "headers": {
      "Origin": "https://dizisol.com"
    }
  },
  "dzb": {
    "base": "https://dizibal.org",
    "referer": "https://dizibal.org/",
    "headers": {
      "Origin": "https://dizibal.org"
    }
  },
  "dzyo": {
    "base": "https://www.diziyo.so",
    "referer": "https://www.diziyo.so/",
    "headers": {
      "Origin": "https://www.diziyo.so"
    }
  },
  "dzr": {
    "base": "https://diziroll.club",
    "referer": "https://diziroll.club/",
    "headers": {
      "Origin": "https://diziroll.club"
    }
  },
  "fmk_rapid": {
    "base": "https://rapid.filmmakinesi.to",
    "referer": "https://filmmakinesi.to/",
    "headers": {
      "Origin": "https://filmmakinesi.to",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  },
  "fmk": {
    "base": "https://filmmakinesi.to",
    "referer": "https://filmmakinesi.to/",
    "headers": {
      "Origin": "https://filmmakinesi.to",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  },
  "dzm": {
    "base": "https://www.dizimom.surf",
    "referer": "https://www.dizimom.surf/",
    "headers": {
      "Origin": "https://www.dizimom.surf",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  },
  "hdp": {
    "base": "https://hdplayersystem.com",
    "referer": "https://www.dizimom.surf/",
    "headers": {
      "Origin": "https://hdplayersystem.com",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
    }
  },
  "kvip": {
    "base": "https://cizgimax.online",
    "referer": "https://cizgimax.online/",
    "headers": {
      "Origin": "https://cizgimax.online",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36"
    }
  },
  "czm": {
    "base": "https://cizgimax.online",
    "referer": "https://cizgimax.online/",
    "headers": {
      "Origin": "https://cizgimax.online",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36"
    }
  },
  "hdm": {
    "base": "https://hdmomplayer.com",
    "referer": "https://www.dizimom.surf/",
    "headers": {
      "Origin": "https://hdmomplayer.com",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      "X-Requested-With": "XMLHttpRequest",
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"
    }
  },
  "fmk_close": {
    "base": "https://closeload.filmmakinesi.to",
    "referer": "https://filmmakinesi.to/",
    "headers": {
      "Origin": "https://filmmakinesi.to",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
    }
  },
  "sibnet": {
    "base": "https://video.sibnet.ru",
    "referer": "https://video.sibnet.ru/",
    "headers": {
      "Origin": "https://video.sibnet.ru",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
    }
  },
  "ybd": {
    "base": "https://yabancidizi.news",
    "referer": "https://yabancidizi.news/",
    "headers": {
      "Origin": "https://yabancidizi.news",
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
      "X-Requested-With": "XMLHttpRequest",
      "Accept": "application/json, text/javascript, */*; q=0.01"
    }
  },
  "imdbRating": {
    "base": "https://cinepulse.cinepulse.workers.dev/api/imdbRating"
  },
  "trakt_token": {
    "base": "https://cinepulse.cinepulse.workers.dev/api/trakt_token"
  },
  "xtream_panels": {
    "base": "https://cinepulse.cinepulse.workers.dev/api/xtream_panels"
  },
  "aria_key": {
    "base": "https://cinepulse.cinepulse.workers.dev/api/aria_key"
  }
};
