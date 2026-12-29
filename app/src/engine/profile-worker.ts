import { withHeightProfile } from './pkg/bh_wasm.js';
import { serve } from './serve';
import type { Member, ProfileRequest } from './types';

serve(({ member, profile }: ProfileRequest): Member => withHeightProfile(member, profile));
