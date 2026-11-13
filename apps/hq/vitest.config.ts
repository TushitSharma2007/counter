import { defineConfig } from 'vitest/config';

// Unit tests only: no HQ server (it needs the secret key), no plugins.
export default defineConfig({ test: {} });
