// Pure loyalty logic: rules schema and engine. No React, no Supabase, no POS imports; also runs on
// Deno (edge functions import it through the functions' import map).
export {
  evaluate,
  NEW_CARD,
  type CardState,
  type Evaluation,
  type RejectCode,
  type RewardGrant,
  type StampEvent,
} from './logic/evaluate.ts';
export { HappyHour, Program, Reward, TEMPLATES, Tier, type ProgramInput } from './logic/program.ts';
export { checkBasicTap, parseBasicTap, type BasicTap, type TapCheck } from './logic/tap.ts';
export {
  decideClaim,
  rewardTitle,
  type ClaimDecision,
  type ClaimInput,
  type RewardOut,
  type StampMethod,
  type StampMode,
} from './logic/claim.ts';
export { maskPhone, tiersForOutlet } from './logic/outlet.ts';
export { MIRROR_PLACEHOLDER, ntagCommands, type NtagChip, type NtagPlan } from './logic/ntag.ts';
export {
  fromBase64Url,
  QR_STEP_SECONDS,
  qrStep,
  readQr,
  signQr,
  toBase64Url,
  verifyQr,
  type QrCheck,
} from './logic/qr.ts';
