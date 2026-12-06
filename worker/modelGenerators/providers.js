// Built-in generators. Each entry is a provider module (see registry.js).
import { tripoProvider } from './tripo.js';

export function builtinProviders() {
	return [tripoProvider];
}
