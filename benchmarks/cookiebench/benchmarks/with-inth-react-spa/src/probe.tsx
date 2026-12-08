import {
  controlledScript,
  initializeBridge,
  updateBridge,
} from "@cookiebench/fixture-support";
import {
  useSaveConsents,
  useScriptLoader,
  useSetActiveUI,
  useSnapshot,
} from "@inth/react";
import type { Script } from "@inth/react";
import { useEffect, useState } from "react";

const workloadMap: Record<string, string> = {
  analytics: "measurement",
  marketing: "marketing",
};
function pick<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const [category, value] of Object.entries(record)) {
    const mapped = workloadMap[category];
    if (mapped) {
      out[mapped] = value;
    }
  }
  return out;
}

export function Probe() {
  const snapshot = useSnapshot();
  const setActiveUI = useSetActiveUI();
  const saveConsents = useSaveConsents();
  const [scripts, setScripts] = useState<Script[]>([]);
  useEffect(() => {
    initializeBridge();
    const count = Number(
      new URL(location.href).searchParams.get("scripts") ?? 2
    );
    setScripts(
      Array.from({ length: count }, (_, index) => {
        const purpose = index % 2 === 0 ? "analytics" : "marketing";
        const workloadCategory = index % 2 === 0 ? "measurement" : "marketing";
        return {
          category: purpose,
          id: `script-${index}`,
          purpose,
          src: controlledScript(`script-${index}`, workloadCategory),
        };
      })
    );
  }, []);
  useScriptLoader(scripts);
  useEffect(() => {
    updateBridge({
      effectivePermissions: pick(snapshot.effectivePermissions),
      explicitChoice: snapshot.explicitChoice && {
        categories: pick(snapshot.explicitChoice.categories),
      },
      resolution: snapshot.resolution,
    });
  }, [snapshot]);
  return (
    <div>
      <button
        id="reopen-preferences"
        type="button"
        onClick={() => setActiveUI("dialog")}
      >
        Privacy preferences
      </button>
      <button
        id="withdraw-consent"
        type="button"
        onClick={() => {
          void saveConsents("none");
        }}
      >
        Withdraw optional consent
      </button>
    </div>
  );
}
