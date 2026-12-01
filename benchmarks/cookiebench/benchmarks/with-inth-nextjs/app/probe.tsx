"use client";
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
} from "@inth/nextjs";
import { useEffect, useState } from "react";

// The Inth testing policy also offers `functionality`. The bridge reports the
// two workload categories only, as the c15t fixture's `consentCategories` does.
const workload = new Set(["measurement", "marketing"]);
function pick<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).filter(([category]) => workload.has(category))
  );
}

export function Probe() {
  const snapshot = useSnapshot();
  const setActiveUI = useSetActiveUI();
  const saveConsents = useSaveConsents();
  const [scripts, setScripts] = useState<
    { id: string; category: "measurement" | "marketing"; src: string }[]
  >([]);
  useEffect(() => {
    initializeBridge();
    const count = Number(
      new URL(location.href).searchParams.get("scripts") ?? 2
    );
    setScripts(
      Array.from({ length: count }, (_, index) => {
        const category = index % 2 === 0 ? "measurement" : "marketing";
        return {
          category,
          id: `script-${index}`,
          src: controlledScript(`script-${index}`, category),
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
