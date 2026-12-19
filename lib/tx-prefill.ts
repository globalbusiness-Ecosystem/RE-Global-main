/** The name of the browser event the deal screen sends to fill the "prepare a step" form (step, its values and the wallet that signs). */
export const PREFILL_EVENT = 'tx-build-prefill';

/** The event the "prepare a step" form sends when it has built a request file for the arbiters; the signing card listens and shows it. */
export const ARBITER_REQUEST_EVENT = 'arbiter-request-ready';

/** The event the signing buttons send with a transaction signed in the wallet; the send card fills itself and checks it. */
export const SIGNED_TX_EVENT = 'signed-tx-ready';
