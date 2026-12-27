// First: Vite adds the styles from this module, and an element that is defined
// before them finds itself inline and without a height.
import "./playground.css";
import { config } from "@hotwired/turbo";
import "turbo-virtual";
import "./controls.ts";
import "./go-to.ts";
import "./retry.ts";
import { startStale } from "./stale.ts";
import { startStatus } from "./status.ts";

// By default Turbo disables a button while its form is submitted, and a disabled button
// loses the focus: a reader with a keyboard would have to tab back to it each time.
config.forms.submitter = "aria-disabled";

startStatus();
startStale();
