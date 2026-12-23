let installed = null;
export function setTransport(transport) {
    installed = transport;
}
export function getTransport() {
    if (!installed) {
        throw new Error('No transport is installed: call setTransport() before translating');
    }
    return installed;
}
