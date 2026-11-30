// Checks the terminal Bluetooth code against fixed vectors.
//
// The same vectors are in `pi-terminal/tests/test_codes.py`. If either side
// changes how the code is made, one of the two checks fails, instead of every
// terminal check-in failing at the door.
import { bluetoothCode, bluetoothWindow, verifyBluetoothCode, terminalSecret } from "@/lib/terminals";

const VECTORS: [string, number, number, string][] = [
  ["test-secret-1", 4242, 58000000, "e4b290175471d037"],
  ["Zx9_-abc", 1, 0, "cd149de4a701331b"],
  ["Zx9_-abc", 65535, 123456789, "17826e0df661df9c"],
];

let failed = 0;
for (const [secret, major, window, expected] of VECTORS) {
  const actual = bluetoothCode(secret, major, window);
  if (actual !== expected) {
    failed++;
    console.error(`FAIL ${secret} ${major} ${window}: ${actual} != ${expected}`);
  }
}

// Round trip through verify, including the window either side.
const terminal = { _id: "64b000000000000000000001", secretVersion: 1, beaconMajor: 77 };
const secret = terminalSecret(terminal);
const now = Date.now();
const w = bluetoothWindow(now);
for (const offset of [-1, 0, 1]) {
  if (!verifyBluetoothCode(terminal, bluetoothCode(secret, 77, w + offset), now)) {
    failed++;
    console.error(`FAIL verify offset ${offset}`);
  }
}
if (verifyBluetoothCode(terminal, bluetoothCode(secret, 77, w - 3), now)) {
  failed++;
  console.error("FAIL stale code accepted");
}
if (verifyBluetoothCode({ ...terminal, secretVersion: 2 }, bluetoothCode(secret, 77, w), now)) {
  failed++;
  console.error("FAIL revoked secret accepted");
}

if (failed) {
  console.error(`${failed} terminal code check(s) failed`);
  process.exit(1);
}
console.log("terminal codes ok");
