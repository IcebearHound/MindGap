import { onDemand } from '../ui/onDemand.tsx';

export const Proofreading = onDemand(async () => ({
  default: (await import('./Proofreading.tsx')).Proofreading,
}));
