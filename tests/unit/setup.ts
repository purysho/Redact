import { afterEach } from 'vitest';
import { unzipSync } from 'fflate';
import { setFflateRuntime, type FflateModule } from '../../src/import/runtime';

// Unit tests run in Node's module sandbox, where the browser loader's Function-based dynamic import is not
// available. Hand the real fflate module to the runtime loader directly so DOCX tests exercise the same code.
setFflateRuntime({ unzipSync } as unknown as FflateModule);

// Keep tests hermetic: clear web storage where a DOM-like environment provides it.
afterEach(() => {
  if (typeof localStorage !== 'undefined') localStorage.clear();
});
