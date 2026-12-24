'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const core = require('../research-core');

function parseArgs(argv) {
  const options = { inputs: [], output: path.join(__dirname, '..', 'research-data.json') };
  for (const arg of argv) {
    if (arg.startsWith('--afad-dir=')) options.inputs.push({ file: arg.slice('--afad-dir='.length), source: 'AFAD', directory: true });
    else if (arg.startsWith('--kandilli-dir=')) options.inputs.push({ file: arg.slice('--kandilli-dir='.length), source: 'Kandilli', directory: true });
    else if (arg.startsWith('--afad=')) options.inputs.push({ file: arg.slice('--afad='.length), source: 'AFAD' });
    else if (arg.startsWith('--kandilli=')) options.inputs.push({ file: arg.slice('--kandilli='.length), source: 'Kandilli' });
    else if (arg.startsWith('--output=')) options.output = path.resolve(arg.slice('--output='.length));
    else if (arg.startsWith('--')) throw new Error('Bilinmeyen seçenek: ' + arg);
    else options.inputs.push({ file: arg, source: options.inputs.length ? 'Kandilli' : 'AFAD' });
  }
  return options;
}

const SUPPORTED_EXTENSIONS = new Set(['.csv', '.tsv', '.json', '.geojson', '.xml', '.isf', '.sfile', '.s', '.txt', '.dat', '']);

function collectFiles(input) {
  const fullPath = path.resolve(input.file);
  if (!fs.existsSync(fullPath)) throw new Error('Dosya veya klasör bulunamadı: ' + fullPath);
  const stat = fs.statSync(fullPath);
  if (stat.isFile()) return [fullPath];
  if (!stat.isDirectory()) throw new Error('Girdi normal bir dosya veya klasör değil: ' + fullPath);
  const found = [];
  function walk(directory) {
    const entries = fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) walk(absolute);
      else if (entry.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) found.push(absolute);
    }
  }
  walk(fullPath);
  return found;
}

function sha256(content) {
  return crypto.createHash('sha256').update(content).digest('hex');
}

function main() {
  const options = parseArgs(process.argv.slice(2));
  if (!options.inputs.length) {
    console.error('Kullanım: node scripts/import-afad-catalog.js --afad-dir=AFAD_DOSYALARI/ --kandilli-dir=KANDILLI_DOSYALARI/');
    console.error('Tekil dosya: --afad=AFAD.csv --kandilli=KANDILLI.isf');
    process.exitCode = 2;
    return;
  }

  const groups = [];
  const sourceFiles = [];
  for (const input of options.inputs) {
    const files = collectFiles(input);
    if (!files.length) throw new Error(input.source + ' için klasörde desteklenen katalog dosyası bulunamadı: ' + input.file);
    for (const fullPath of files) {
      const extension = path.extname(fullPath).toLowerCase();
      if (!SUPPORTED_EXTENSIONS.has(extension)) throw new Error('Desteklenmeyen dosya uzantısı: ' + fullPath);
      const buffer = fs.readFileSync(fullPath);
      const content = buffer.toString('utf8');
      const events = core.parseFileContent(fullPath, content, input.source);
      if (!events.length) throw new Error(input.source + ' dosyasında desteklenen deprem kaydı bulunamadı: ' + fullPath);
      groups.push(events);
      sourceFiles.push({
        source: input.source,
        fileName: path.basename(fullPath),
        parsedRecords: events.length,
        byteSize: buffer.length,
        sha256: sha256(buffer)
      });
      console.log(input.source + ': ' + events.length + ' kayıt okundu (' + path.basename(fullPath) + ')');
    }
  }

  const merged = core.mergeEvents(groups).filter(event =>
    core.dateInRange(event, '2011-01-01', '2026-12-24') && event.magnitude >= 2.0
  );

  const regionConfigPath = path.join(__dirname, '..', 'research-regions.json');
  const regionConfig = fs.existsSync(regionConfigPath)
    ? JSON.parse(fs.readFileSync(regionConfigPath, 'utf8'))
    : { studyAreas: {} };

  const output = {
    meta: {
      title: 'Marmara Pulse KAF Marmara Deprem Araştırma Arşivi',
      status: 'catalog_files_imported',
      sourceMethod: 'AFAD web Deprem Kataloğu dosya çıktısı; Kandilli katalog dosyası ayrı kaynak olarak eşleştirildi',
      sourceFiles,
      studyAreas: regionConfig.studyAreas || {},
      datasetPackages: [{
        id: 'marmara-kaf-2011-2026',
        label: 'KAF Marmara · 2011–2026 tam arşiv',
        status: 'ready',
        recordCount: merged.length,
        file: path.basename(options.output)
      }],
      importedAt: new Date().toISOString(),
      startDate: '2011-01-01',
      endDate: '2026-12-24',
      minMagnitude: 2.0,
      maxMagnitude: null,
      depthFilter: false,
      recordCount: merged.length,
      duplicateMergePolicy: 'Aynı kaynakta yinelenen olay kimlikleri ve farklı kaynaklardaki zaman/konum/büyüklük yakın eşleşmeleri denetlenerek birleştirilir.',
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
  console.log('Birleştirilmiş olay sayısı (01.01.2011–24.12.2026, M≥2.0): ' + merged.length);
}

try { main(); }
catch (error) {
  console.error('İçe aktarma başarısız: ' + error.message);
  process.exitCode = 1;
}
