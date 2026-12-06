// Built-in generators. Each entry is a provider module (see registry.js).
// Add a new one by exporting an object with the same shape as tripoProvider
// and appending it here. meshyProvider is the documented stub.
import { meshyProvider } from './meshy.js';
import { tripoProvider } from './tripo.js';

export function builtinProviders() {
	return [tripoProvider, meshyProvider];
}
