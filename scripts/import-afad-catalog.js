'use strict';

const fs = require('node:fs');
const path = require('node:path');
const core = require('../research-core');

function parseArgs(argv) {
  const options = { inputs: [], output: path.join(__dirname, '..', 'research-data.json') };
  for (const arg of argv) {
    if (arg.startsWith('--afad=')) options.inputs.push({ file: arg.slice(7), source: 'AFAD' });
    else if (arg.startsWith('--kandilli=')) options.inputs.push({ file: arg.slice(11), source: 'Kandilli' });
    else if (arg.startsWith('--output=')) options.output = path.resolve(arg.slice(9));
    else if (arg.startsWith('--')) throw new Error('Bilinmeyen seçenek: ' + arg);
    else options.inputs.push({ file: arg, source: options.inputs.length ? 'Kandilli' : 'AFAD' });
  }
  return options;
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.inputs.length) {
    console.error('Kullanım: node scripts/import-afad-catalog.js --afad=AFAD_SFILE.txt [--kandilli=KANDILLI_SFILE.txt] [--output=research-data.json]');
    process.exitCode = 2;
    return;
  }

  const groups = [];
  const sourceFiles = [];
  for (const input of options.inputs) {
    const fullPath = path.resolve(input.file);
    if (!fs.existsSync(fullPath)) throw new Error('Dosya bulunamadı: ' + fullPath);
    const content = fs.readFileSync(fullPath, 'utf8');
    const events = core.parseFileContent(fullPath, content, input.source);
    if (!events.length) throw new Error(input.source + ' dosyasında desteklenen deprem kaydı bulunamadı: ' + input.file);
    groups.push(events);
    sourceFiles.push({
      source: input.source,
      fileName: path.basename(fullPath),
      parsedRecords: events.length,
      byteSize: fs.statSync(fullPath).size
    });
    console.log(input.source + ': ' + events.length + ' kayıt okundu (' + path.basename(fullPath) + ')');
  }

  const merged = core.mergeEvents(groups).filter(event => {
    const year = new Date(event.time).getUTCFullYear();
    return year >= 2011 && year <= 2026 && event.magnitude >= 2.0;
  });

  const output = {
    meta: {
      title: 'Marmara Pulse KAF Marmara Deprem Araştırma Arşivi',
      status: 'verified_catalog_files_imported',
      sourceMethod: 'AFAD web Deprem Kataloğu dosya çıktısı; Kandilli katalog dosyası ayrı kaynak olarak eşleştirildi',
      sourceFiles,
      importedAt: new Date().toISOString(),
      startDate: '2011-01-01',
      endDate: '2026-12-24',
      minMagnitude: 2.0,
      maxMagnitude: null,
      depthFilter: false,
      recordCount: merged.length,
      duplicateMergePolicy: 'Olay kimliği varsa kimliğe; yoksa zaman/konum/büyüklük yakınlığına göre farklı kaynaklar arasında tekilleştirme.',
      limitations: [
        'Bu dosya deprem kataloğudur; fay kayma hızı verisi değildir.',
        'Kuzey/güney kolu ataması uygulamadaki koordinat pencerelerine göre yapılır; pencereler bilimsel fay geometrisiyle doğrulanmalıdır.',
        'Katalog eksikleri gerçek sismik sessizlik olarak yorumlanmaz.'
      ]
    },
    events: merged
  };

  fs.writeFileSync(options.output, JSON.stringify(output, null, 2) + '\n', 'utf8');
  console.log('Arşiv yazıldı: ' + options.output);
  console.log('Birleştirilmiş olay sayısı (2011–2026, M≥2.0): ' + merged.length);
}

try { main(); }
catch (error) {
  console.error('İçe aktarma başarısız: ' + error.message);
  process.exitCode = 1;
}
