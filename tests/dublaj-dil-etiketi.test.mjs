import test from 'node:test';
import assert from 'node:assert/strict';

import {
  trSesAdiMi,
  m3u8AudioSatiriTrMi,
  m3u8TrSesVarMi,
} from '../src/providers/ortakCekirdek.js';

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
