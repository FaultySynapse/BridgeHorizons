import { handbook } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Handbook } from './types';

serve((): Handbook => handbook());
