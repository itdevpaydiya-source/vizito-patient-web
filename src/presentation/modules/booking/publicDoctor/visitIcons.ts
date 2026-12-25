import { Building2, House, Video } from 'lucide-react';
import type { VisitType } from './publicDoctor';

export const visitIcons: Record<VisitType, typeof Building2> = { IN_PERSON: Building2, VIDEO: Video, HOME_VISIT: House };
