import { handbook } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Handbook, Site } from './types';

serve((site: Site): Handbook => handbook(site));
