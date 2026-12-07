import node from '@astrojs/node';
import svelte from '@astrojs/svelte';
import inth from '@inth/astro';
import { testing } from '@inth/astro/testing';
import { defineConfig } from 'astro/config';

export default defineConfig({
	adapter: node({ mode: 'standalone' }),
	integrations: [
		svelte(),
		inth({
			mode: testing(),
		}),
	],
	output: 'server',
});
