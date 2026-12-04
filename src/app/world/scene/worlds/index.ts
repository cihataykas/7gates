import type { GateWorldId } from '../realm-store';
import { beach } from './beach';
import { city } from './city';
import { forest } from './forest';
import { storm } from './storm';
import { summit } from './summit';
import { train } from './train';
import type { WorldDef } from './types';
import { underworld } from './underworld';

// The worlds behind the islands' gates, by id.
export const WORLDS: Record<GateWorldId, WorldDef> = { storm, summit, underworld, city, forest, beach, train };
