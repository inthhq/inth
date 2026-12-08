import { pageHTML } from "@cookiebench/fixture-support/page";
import { createRoot } from "react-dom/client";

import { Interaction } from "./interaction.tsx";

const root = document.querySelector("#root");
if (root) {
  createRoot(root).render(
    <>
      <div dangerouslySetInnerHTML={{ __html: pageHTML }} />
      <Interaction />
    </>
  );
}
