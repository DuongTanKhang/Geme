import OfflinePosScreen from "../offline-pos-screen";

// This document contains no account or order data. The client unlocks only
// after verifying a device-bound grant and a complete local snapshot.
export default function OfflinePosPage() {
  return <OfflinePosScreen />;
}
