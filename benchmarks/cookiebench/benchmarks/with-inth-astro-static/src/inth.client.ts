import { controlledScript } from "@cookiebench/fixture-support";
import type { InthClientOptionsExtension } from "@inth/astro";

const scripts =
  typeof window === "undefined"
    ? [
        {
          category: "analytics" as const,
          id: "script-0",
          src: "/controlled/script?category=measurement&id=script-0",
        },
        {
          category: "marketing" as const,
          id: "script-1",
          src: "/controlled/script?category=marketing&id=script-1",
        },
      ]
    : (() => {
        const count = Number(
          new URL(window.location.href).searchParams.get("scripts") ?? 2
        );
        return Array.from({ length: count }, (_, index) => {
          const isAnalytics = index % 2 === 0;
          return {
            category: isAnalytics
              ? ("analytics" as const)
              : ("marketing" as const),
            id: `script-${index}`,
            src: controlledScript(
              `script-${index}`,
              isAnalytics ? "measurement" : "marketing"
            ),
          };
        });
      })();

const extension: InthClientOptionsExtension = {
  scripts,
};

export default extension;
