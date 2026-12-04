// The tutorial video: real recordings of the app (apps/pos/tutorial/record.spec.ts), one step at a
// time, with the narration placed where each step happened, captions and chapter titles. 16:9.
import { cx } from '@repo/ui';
import {
  AbsoluteFill,
  Html5Audio,
  interpolate,
  OffthreadVideo,
  Sequence,
  staticFile,
  useCurrentFrame,
} from 'remotion';
import { RECORDINGS } from '../../../../apps/pos/tutorial/steps.ts';
import { easeOut } from '../lib/anim.ts';
import timeline from './timeline.generated.json';
import voice from './voice.generated.json';

export const TUTORIAL_FPS = 30;
const W = 1920;
const H = 1080;
const INTRO_S = 4;
const END_S = 6;
const f = (seconds: number) => Math.round(seconds * TUTORIAL_FPS);

interface Word {
  text: string;
  start: number;
  end: number;
}
interface RecordingTimeline {
  id: string;
  device: 'desktop' | 'tablet' | 'phone';
  video: string;
  width: number;
  height: number;
  duration: number;
  chapters: { title: string; at: number }[];
  steps: { id: string; at: number; duration: number }[];
}

const recordings = (timeline as { recordings: RecordingTimeline[] }).recordings;
const words = new Map(
  (voice as { segments: { id: string; words: Word[]; audio: string }[] }).segments.map((s) => [
    s.id,
    s,
  ]),
);
const allChapters = RECORDINGS.flatMap((r) => r.chapters);

/** Where each recording starts in the video, in frames. */
const starts: number[] = [];
let cursor = f(INTRO_S);
for (const r of recordings) {
  starts.push(cursor);
  cursor += f(r.duration);
}
export const TUTORIAL_FRAMES = Math.max(cursor + f(END_S), f(INTRO_S + END_S));

function useFade(start: number, length = 12) {
  const frame = useCurrentFrame();
  return interpolate(frame, [start, start + length], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: easeOut,
  });
}

function Intro() {
  const t = useFade(4, 16);
  const rule = useFade(14, 20);
  return (
    <AbsoluteFill className="items-start justify-center bg-canvas px-[180px] text-ink">
      <p
        className="text-[24px] font-medium tracking-[0.16em] text-ink-2 uppercase"
        style={{ opacity: t }}
      >
        Tutorial
      </p>
      <h1
        className="mt-3 font-display text-[110px] leading-none font-semibold tracking-[-0.03em]"
        style={{ opacity: t }}
      >
        How to use Counter
      </h1>
      <div
        className="mt-8 h-px w-[900px] origin-left bg-line-strong"
        style={{ transform: `scaleX(${rule})` }}
      />
      <p
        className="mt-8 max-w-[1100px] text-[34px] leading-snug text-ink-2"
        style={{ opacity: rule }}
      >
        From signing up a café to closing the day: every screen, one step at a time.
      </p>
    </AbsoluteFill>
  );
}

function End() {
  const t = useFade(2, 16);
  return (
    <AbsoluteFill className="items-start justify-center bg-ink px-[180px] text-canvas">
      <h2
        className="font-display text-[96px] leading-none font-semibold tracking-[-0.03em]"
        style={{ opacity: t }}
      >
        That’s Counter.
      </h2>
      <div className="mt-10 flex flex-col gap-4 text-[32px]" style={{ opacity: useFade(14, 16) }}>
        <p>
          <span className="text-canvas/60">Open it: </span>
          counter-pos.acceleron-ai-worker.workers.dev
        </p>
        <p>
          <span className="text-canvas/60">Windows and Android apps: </span>
          github.com/TushitSharma2007/counter/releases
        </p>
        <p>
          <span className="text-canvas/60">Help: </span>Counter support, +91 91833 11558
        </p>
      </div>
    </AbsoluteFill>
  );
}

/** The spoken words of the current step, lighting up as they're said. */
function Captions({ stepId, from }: { stepId: string | undefined; from: number }) {
  const frame = useCurrentFrame();
  const seg = stepId ? words.get(stepId) : undefined;
  if (!seg) return null;
  const now = (frame - from) / TUTORIAL_FPS;
  return (
    <p className="text-[34px] leading-[1.3] font-medium tracking-[-0.01em]">
      {seg.words.map((w, i) => (
        <span key={i} className={now >= w.start ? 'text-ink' : 'text-ink-3'}>
          {w.text}{' '}
        </span>
      ))}
    </p>
  );
}

function RecordingScene({ rec }: { rec: RecordingTimeline }) {
  const frame = useCurrentFrame();
  const now = frame / TUTORIAL_FPS;
  const chapterIdx = rec.chapters.reduce((found, c, i) => (now >= c.at ? i : found), 0);
  const chapter = rec.chapters[chapterIdx];
  const chapterNumber = allChapters.findIndex((c) => c.title === chapter?.title) + 1;
  const stepIdx = rec.steps.reduce((found, s, i) => (now >= s.at ? i : found), 0);
  const step = rec.steps[stepIdx];
  const chapterSteps = RECORDINGS.find((r) => r.id === rec.id)?.chapters[chapterIdx]?.steps ?? [];
  const stepInChapter =
    Math.max(
      0,
      chapterSteps.findIndex((s) => s.id === step?.id),
    ) + 1;
  const chapterIn = useFade(f(chapter?.at ?? 0), 14);

  const phone = rec.device === 'phone';
  const area = phone ? { w: 520, h: 860 } : { w: 1560, h: 790 };
  const scale = Math.min(area.w / rec.width, area.h / rec.height);
  const vw = Math.round(rec.width * scale);
  const vh = Math.round(rec.height * scale);

  return (
    <AbsoluteFill className="bg-canvas text-ink" style={{ fontFamily: 'var(--font-ui)' }}>
      <div
        className="absolute top-[44px] right-[64px] left-[64px] flex items-baseline justify-between"
        style={{ opacity: chapterIn }}
      >
        <p className="text-[30px] font-semibold">
          <span className="num mr-3 text-ink-3">{String(chapterNumber).padStart(2, '0')}</span>
          {chapter?.title}
        </p>
        <p className="num text-[22px] text-ink-2">
          Step {stepInChapter} of {chapterSteps.length}
        </p>
      </div>

      <div
        className={cx(
          'absolute overflow-hidden border border-line-strong bg-surface shadow-float',
          phone ? 'rounded-[36px]' : 'rounded-[14px]',
        )}
        style={{ width: vw, height: vh, top: phone ? 130 : 110, left: phone ? 200 : (W - vw) / 2 }}
      >
        <OffthreadVideo src={staticFile(rec.video.replace(/.webm$/, '.mp4'))} muted style={{ width: vw, height: vh }} />
      </div>

      {phone ? (
        <div className="absolute right-[120px] left-[820px] top-[300px]">
          <Captions stepId={step?.id} from={f(step?.at ?? 0)} />
        </div>
      ) : (
        <div className="absolute right-[180px] bottom-[42px] left-[180px] text-center">
          <Captions stepId={step?.id} from={f(step?.at ?? 0)} />
        </div>
      )}

      {rec.steps.map((s) => {
        const audio = words.get(s.id)?.audio;
        return audio ? (
          <Sequence key={s.id} from={f(s.at)} durationInFrames={f(s.duration + 0.5)}>
            <Html5Audio src={staticFile(audio)} />
          </Sequence>
        ) : null;
      })}
    </AbsoluteFill>
  );
}

export function Tutorial() {
  return (
    <AbsoluteFill className="bg-canvas" style={{ width: W, height: H }}>
      <Sequence durationInFrames={f(INTRO_S)} name="intro">
        <Intro />
      </Sequence>
      {recordings.map((rec, i) => (
        <Sequence key={rec.id} from={starts[i]} durationInFrames={f(rec.duration)} name={rec.id}>
          <RecordingScene rec={rec} />
        </Sequence>
      ))}
      <Sequence from={cursor} durationInFrames={f(END_S)} name="end">
        <End />
      </Sequence>
    </AbsoluteFill>
  );
}
