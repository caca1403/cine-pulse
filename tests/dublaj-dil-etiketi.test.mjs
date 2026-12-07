import test from 'node:test';
import assert from 'node:assert/strict';

import {
  trSesAdiMi,
  m3u8AudioSatiriTrMi,
  m3u8TrSesVarMi,
} from '../src/providers/ortakCekirdek.js';
import { getStreams as nitrogenGetStreams } from '../src/providers/cekirdekler/nitrogen.js';

test('trSesAdiMi: İngilizce Dublaj ve yabancı dilleri reddeder, gerçek Türkçe sesleri kabul eder', () => {
  assert.equal(trSesAdiMi('İngilizce Dublaj', ''), false);
  assert.equal(trSesAdiMi('İngilizce Dublaj', 'en'), false);
  assert.equal(trSesAdiMi('English Dub', 'eng'), false);
  assert.equal(trSesAdiMi('Almanca Dublaj', 'de'), false);
  assert.equal(trSesAdiMi('Orijinal', ''), false);
  assert.equal(trSesAdiMi('audio_1', 'en'), false);

  assert.equal(trSesAdiMi('Türkçe Dublaj', ''), true);
  assert.equal(trSesAdiMi('Türkçe Ses', 'tr'), true);
  assert.equal(trSesAdiMi('Turkish', 'tur'), true);
  assert.equal(trSesAdiMi('audio_1', 'tr'), true);
  assert.equal(trSesAdiMi('Dublaj', ''), true);
});

test('m3u8TrSesVarMi: #EXT-X-MEDIA NAME="İngilizce Dublaj" satırını reddeder', () => {
  const sahtePl = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="İngilizce Dublaj",LANGUAGE="en",DEFAULT=YES,URI="a1.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=1200000,AUDIO="a0"',
    'v.m3u8',
  ].join('\n');
  assert.equal(m3u8TrSesVarMi(sahtePl), false);

  const gercekTrPl = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="English",LANGUAGE="en",DEFAULT=YES,URI="a1.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="Türkçe",LANGUAGE="tr",DEFAULT=NO,URI="a2.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=1200000,AUDIO="a0"',
    'v.m3u8',
  ].join('\n');
  assert.equal(m3u8TrSesVarMi(gercekTrPl), true);
  assert.equal(m3u8AudioSatiriTrMi('#EXT-X-MEDIA:TYPE=AUDIO,NAME="İngilizce Dublaj"'), false);
});

test('Nitrogen: window.__PLAYER__.audios "İngilizce Dublaj" olduğunda trSes:false ve dilDurumu:"altyazi" döner', async () => {
  const gercekFetch = globalThis.fetch;
  const masterUrl = 'https://pilavyerplay.top/api/stream.php?v=bm23&token=t1';

  globalThis.fetch = async (girdi) => {
    const u = String(girdi || '');
    if (u.includes('api.themoviedb.org/3/tv/46786')) {
      return new Response(JSON.stringify({
        id: 46786,
        name: 'Bates Motel',
        original_name: 'Bates Motel',
        first_air_date: '2013-03-18',
      }), { status: 200 });
    }
    if (u.includes('dizibal.org/ara/oneri')) {
      return new Response(JSON.stringify({
        series: [{ title: 'Bates Motel', url: 'https://dizibal.org/series/bates-motel', meta: '2013' }],
      }), { status: 200 });
    }
    if (u.includes('dizibal.org/series/bates-motel/season/2/episode/3')) {
      return new Response('<div data-pv="pv_bm_2_3"></div><script src="https://pilavyerplay.top/assets/js/core.js"></script>', { status: 200 });
    }
    if (u.includes('pilavyerplay.top/assets/js/s.php?s=pv_bm_2_3')) {
      return new Response(`window.__PLAYER__ = ${JSON.stringify({
        stream: masterUrl,
        audios: [{ label: 'İngilizce Dublaj', lang: '' }],
        subs: [{ lang: 'tr', label: 'Türkçe Altyazı', src: 'https://pilavyerplay.top/subs/tr.vtt' }],
      })};`, { status: 200 });
    }
    if (u === masterUrl) {
      return new Response('#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\nhttps://pilavyer2.top/000.txt\n', { status: 200 });
    }
    return new Response('', { status: 404 });
  };

  try {
    const res = await nitrogenGetStreams('46786', 'tv', 2, 3);
    assert.equal(res.length, 1);
    assert.equal(res[0].trSes, false, 'İngilizce Dublaj trSes:false olmalı');
    assert.equal(res[0].trAltyazi, true);
    assert.equal(res[0].dilDurumu, 'altyazi');
  } finally {
    globalThis.fetch = gercekFetch;
  }
});
