import { pageHTML } from "@cookiebench/fixture-support/page";
import { ConsentBanner, InthProvider, hosted } from "@inth/react";
import { createRoot } from "react-dom/client";

import { Interaction } from "./interaction.tsx";
import { Probe } from "./probe.tsx";

const root = document.querySelector("#root");
if (root) {
  createRoot(root).render(
    <InthProvider
      options={{
        consentCategories: ["necessary", "analytics", "marketing"],
        mode: hosted(),
        projectUrl: "http://127.0.0.1:4511",
      }}
    >
      <div dangerouslySetInnerHTML={{ __html: pageHTML }} />
      <Interaction />
      <Probe />
      <ConsentBanner />
    </InthProvider>
  );
}
