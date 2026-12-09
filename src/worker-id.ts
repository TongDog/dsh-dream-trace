// Session IDs are owned by the creator and survive replay. This namespace also
// identifies workers created before Dreaming stopped writing preset metadata.
export const isWorkerId = (id: string) => /^dreaming-worker-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
