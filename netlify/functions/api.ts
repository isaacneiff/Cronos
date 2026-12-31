import { handleApiRequest } from '../../server/api';

export default async function handler(request: Request): Promise<Response> {
  return handleApiRequest(request);
}

export const config = {
  path: '/api/*',
};
