// Generates the voiceover with Microsoft's free neural voices (the ones Edge's Read Aloud uses), one
// file per script line, with word timestamps so the video cuts on the spoken word. No account
// needed. For ElevenLabs instead, use scripts/voiceover.ts; both write the same files.
//
//   node scripts/voiceover-edge.ts                         Indian English, female (Neerja)
//   EDGE_VOICE=en-IN-PrabhatNeural node scripts/voiceover-edge.ts   male (Prabhat)
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import { SCRIPT } from '../src/script.ts';

const voice = process.env.EDGE_VOICE ?? 'en-IN-NeerjaNeural';
const rate = process.env.EDGE_RATE ?? '+4%';

interface Word {
  text: string;
  start: number;
  end: number;
}

/** Word boundaries from the metadata file (offsets are in 100-nanosecond ticks). */
function wordsFrom(metadata: string): Word[] {
  const words: Word[] = [];
  const found = metadata.matchAll(
    /"Type"\s*:\s*"WordBoundary"\s*,\s*"Data"\s*:\s*(\{[^{}]*\{[^{}]*\}[^{}]*\})/g,
  );
  for (const [, data] of found) {
    const d = JSON.parse(data ?? '{}') as {
      Offset: number;
      Duration: number;
      text: { Text: string };
    };
    words.push({ text: d.text.Text, start: d.Offset / 1e7, end: (d.Offset + d.Duration) / 1e7 });
  }
  return words;
}

/** Puts punctuation back onto the spoken words, so captions read like the script. */
function withPunctuation(words: Word[], line: string): Word[] {
  const tokens = line.split(/\s+/);
  let t = 0;
  return words.map((w) => {
    const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    while (t < tokens.length && plain(tokens[t] ?? '') === '') t += 1;
    const token = tokens[t] ?? w.text;
    if (plain(token) === plain(w.text)) {
      t += 1;
      return { ...w, text: token };
    }
    return w;
  });
}

mkdirSync('public/vo', { recursive: true });
const segments: { id: string; duration: number; audio: string; words: Word[] }[] = [];

for (const { id, text } of SCRIPT) {
  const tts = new MsEdgeTTS();
  await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, {
    wordBoundaryEnabled: true,
  });
  const dir = `public/vo/.tmp-${id}`;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const { audioFilePath, metadataFilePath } = await tts.toFile(dir, text, { rate });
  tts.close();
  renameSync(audioFilePath, `public/vo/${id}.mp3`);
  const words = withPunctuation(
    metadataFilePath ? wordsFrom(readFileSync(metadataFilePath, 'utf8')) : [],
    text,
  );
  rmSync(dir, { recursive: true, force: true });
  const duration = (words.at(-1)?.end ?? 2) + 0.2;
  segments.push({ id, duration, audio: `vo/${id}.mp3`, words });
  console.log(`${id.padEnd(11)} ${duration.toFixed(1)} s  ${String(words.length)} words`);
}

writeFileSync(
  'src/vo.generated.json',
  `${JSON.stringify({ voice: `edge:${voice}`, segments }, null, 2)}\n`,
);
console.log(`Total ${segments.reduce((s, x) => s + x.duration, 0).toFixed(1)} s of voice`);
