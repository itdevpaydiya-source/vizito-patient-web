import apiClient from './index';

export interface LegalAcceptance { document_id: string; version: string; context: string; accepted_at: string; current_version: string | null }

export const fetchMyAcceptancesApi = async (): Promise<LegalAcceptance[]> => (await apiClient.get('/legal/acceptances')).data;
export const acceptTermsApi = async (document_id: string, version: string) =>
  (await apiClient.post('/legal/acceptances', { document_id, version })).data;
