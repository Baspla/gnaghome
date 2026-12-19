import adapter from "@sveltejs/adapter-node";

/** @type {import('@sveltejs/kit').Config} */
const config = {
	kit: {
		adapter: adapter(),
		alias: {
			$shared: '../shared'
		}
	},
	vitePlugin: {
		dynamicCompileOptions: ({ filename }) => {
			if (filename.includes('node_modules')) return undefined;
			// SvelteKit currently generates deprecated const tags in its root component.
			if (filename.replaceAll('\\', '/').endsWith('/.svelte-kit/generated/root.svelte')) {
				return { runes: true, warningFilter: (warning) => warning.code !== 'const_tag_deprecated' };
			}
			return { runes: true };
		}
	},
};

export default config;
