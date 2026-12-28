// zod parses without eval: vite.config.ts resolves "zod" to packages/contracts/src/withoutEval.ts.
import "@karyl-chan/ui/base.css";
import "@karyl-chan/ui/ui.css";
import "./styles/app.css";
// Before the router is made: it reads the address once, as the page starts.
import "./linkResult";

import { useColorScheme } from "@karyl-chan/ui";
import { createPinia } from "pinia";
import { createApp } from "vue";

import App from "./App.vue";
import { translateLibrary } from "./libraryTexts";
import { router } from "./router";

useColorScheme(); // applies the remembered light/dark choice before the first paint of the app

translateLibrary();

createApp(App).use(createPinia()).use(router).mount("#app");
