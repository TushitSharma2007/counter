// Prints the NFC Tools "Advanced NFC commands" for one basic stamp tag (docs/NFC_STAMP_HARDWARE.md).
//   pnpm nfc:commands --url "https://<stamp-domain>/s/<id>?t=<token>&m=00000000000000x000000"
//     [--chip ntag213|ntag215|ntag216] [--password 8hex --pack 4hex] [--current-password 8hex]
// The password is never stored here: keep it with the café's other keys, out of the repo.
import { parseArgs } from 'node:util';
import { ntagCommands } from '../../packages/loyalty-core/src/logic/ntag.ts';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    chip: { type: 'string', default: 'ntag213' },
    password: { type: 'string' },
    pack: { type: 'string' },
    'current-password': { type: 'string' },
  },
});
if (!values.url) throw new Error('--url is required');

const plan = ntagCommands({
  url: values.url,
  chip: values.chip,
  ...(values.password ? { password: values.password } : {}),
  ...(values.pack ? { pack: values.pack } : {}),
  ...(values['current-password'] ? { currentPassword: values['current-password'] } : {}),
});
const [check, ...writes] = plan.commands;
console.log(`1. Send ${check ?? ''} on its own. A new tag answers starting ${plan.expectConfig}.`);
console.log('2. Then send these, in order:');
console.log(writes.join(','));
console.log(`(mirror at page ${String(plan.mirror.page)}, byte ${String(plan.mirror.byte)})`);
