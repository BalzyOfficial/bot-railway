const TOKEN = process.env.BOT_TOKEN;
if (!TOKEN) throw Error('Isi variabel BOT_TOKEN di Railway');
const API = `https://xhfyyvtbgdmawhibmyts.supabase.co/functions/v1/bot/bot${TOKEN}/`;

const kirim = async (method, body) => {
  const form = body instanceof FormData;
  const r = await (await fetch(API + method, {
    method: 'POST',
    headers: form ? {} : { 'content-type': 'application/json' },
    body: form ? body : JSON.stringify(body)
  })).json();
  if (!r.ok) throw Error(r.description);
  return r.result;
};
const ambil = async url => {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw Error('Layanan sedang bermasalah (' + r.status + ')');
  return r.json();
};
const q = encodeURIComponent;

async function tiktok(chat_id, link) {
  const { message_id } = await kirim('sendMessage', { chat_id, text: '⏳ Mencari video...' });
  const edit = text => kirim('editMessageText', { chat_id, message_id, text }).catch(() => {});
  try {
    const res = await ambil('https://www.tikwm.com/api/?url=' + q(link));
    const d = res.data;
    if (res.code !== 0 || !d?.play) throw Error('Video tidak ditemukan');
    if (d.images) throw Error('Slide foto belum didukung');
    const unduh = await fetch(new URL(d.play, 'https://www.tikwm.com'), { signal: AbortSignal.timeout(60000) });
    if (!unduh.ok) throw Error('Download gagal');
    const total = Number(unduh.headers.get('content-length')) || 0;
    const potongan = [];
    let ukuran = 0, terakhir = Date.now();
    for await (const p of unduh.body) {
      potongan.push(p);
      ukuran += p.length;
      if (ukuran > 1e7) throw Error('Video lebih dari 10 MB');
      if (Date.now() - terakhir > 1000) {
        terakhir = Date.now();
        await edit(total ? `⬇️ Mengunduh ${Math.floor(ukuran / total * 100)}%` : `⬇️ Mengunduh ${(ukuran / 1e6).toFixed(1)} MB`);
      }
    }
    await edit('⬆️ Mengirim video...');
    const form = new FormData();
    form.append('chat_id', String(chat_id));
    form.append('document', new File(potongan, 'tiktok.mp4', { type: 'video/mp4' }));
    await kirim('sendDocument', form);
    await edit('✅ Selesai');
  } catch (e) {
    await edit('❌ Gagal: ' + e.message);
  }
}

const perintah = {
  async cuaca(kota) {
    const g = (await ambil(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=id&name=${q(kota)}`)).results?.[0];
    if (!g) throw Error('Kota tidak ditemukan');
    const c = (await ambil(`https://api.open-meteo.com/v1/forecast?latitude=${g.latitude}&longitude=${g.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m`)).current;
    return `Cuaca ${g.name}\nSuhu: ${c.temperature_2m}°C\nKelembapan: ${c.relative_humidity_2m}%\nAngin: ${c.wind_speed_10m} km/jam`;
  },
  async sholat(kota) {
    const t = (await ambil(`https://api.aladhan.com/v1/timingsByCity?country=Indonesia&method=20&city=${q(kota)}`)).data.timings;
    return `Jadwal sholat ${kota} hari ini\nSubuh ${t.Fajr}\nDzuhur ${t.Dhuhr}\nAshar ${t.Asr}\nMaghrib ${t.Maghrib}\nIsya ${t.Isha}`;
  },
  async kurs(mata) {
    const kode = mata.toUpperCase();
    const d = await ambil('https://open.er-api.com/v6/latest/' + q(kode));
    if (d.result !== 'success') throw Error('Kode mata uang tidak dikenal');
    return `1 ${kode} = Rp ${d.rates.IDR.toLocaleString('id')}`;
  },
  async wiki(judul) {
    const d = await ambil('https://id.wikipedia.org/api/rest_v1/page/summary/' + q(judul));
    return `${d.title}\n\n${d.extract}`;
  },
  async terjemah(teks) {
    const d = await ambil(`https://api.mymemory.translated.net/get?langpair=id|en&q=${q(teks)}`);
    return d.responseData.translatedText;
  }
};

const bantuan = `Perintah:
Kirim link TikTok untuk download
/cuaca Jakarta
/sholat Bandung
/kurs USD
/wiki Borobudur
/terjemah selamat pagi
/qr teks apa saja`;

async function olah(m) {
  if (!m?.text) return;
  const chat_id = m.chat.id;
  const link = m.text.match(/https:\/\/(?:[\w-]+\.)?tiktok\.com\/\S+/)?.[0];
  if (link) return tiktok(chat_id, link);
  const [, nama, isi = ''] = m.text.match(/^\/(\w+)(?:@\w+)?\s*([\s\S]*)$/) || [];
  if (!nama) return;
  const balas = text => kirim('sendMessage', { chat_id, text });
  if (nama === 'start' || nama === 'help') return balas(bantuan);
  if (nama !== 'qr' && !Object.hasOwn(perintah, nama)) return;
  if (!isi.trim()) return balas(bantuan);
  try {
    if (nama === 'qr') await kirim('sendPhoto', { chat_id, photo: 'https://api.qrserver.com/v1/create-qr-code/?size=500x500&data=' + q(isi) });
    else await balas(await perintah[nama](isi.trim()));
  } catch (e) {
    await balas('Gagal: ' + e.message);
  }
}

(async () => {
  let offset = 0;
  console.log('Bot jalan');
  for (;;) {
    try {
      for (const u of await kirim('getUpdates', { offset, timeout: 20 })) {
        offset = u.update_id + 1;
        olah(u.message).catch(e => console.error(e.message)); // tidak menunggu, chat lain tetap dilayani
      }
    } catch (e) {
      console.error(e.message);
      await new Promise(ok => setTimeout(ok, 5000));
    }
  }
})();
