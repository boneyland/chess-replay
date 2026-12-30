import { defineConfig } from 'vite';
import { cloudflare } from '@cloudflare/vite-plugin';

// cors: Vite's own answers to OPTIONS would hide the Worker's in the tests
export default defineConfig({ plugins: [cloudflare()], server: { cors: false } });
