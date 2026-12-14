// Scheduled ProjectX imports run in the same Node process as Hono. Mark the
// exact Request object, never a network-visible header or localhost address.
// This is a narrowly scoped capability for the existing scheduler only.
const scheduledRequests = new WeakSet<Request>();
const syncUrl = 'http://localhost/api/projectx/sync';

export function createScheduledProjectXSyncRequest(connectionId: string, signal?: AbortSignal, options?: {fullHistory?:boolean;eventTriggered?:boolean}): Request {
  const request = new Request(syncUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ connectionId, ...(options?.fullHistory?{fullHistory:true}:{}), ...(options?.eventTriggered?{eventTriggered:true}:{}) }),
    signal,
  });
  scheduledRequests.add(request);
  return request;
}

export function consumeScheduledProjectXSyncRequest(request: Request): boolean {
  if (request.url !== syncUrl || request.method !== 'POST') return false;
  return scheduledRequests.delete(request);
}
