import { inthHandle } from '@inth/svelte/kit';

import { scripts } from './lib/scripts';

export const handle = inthHandle({ scripts });
