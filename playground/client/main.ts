// First: Vite adds the styles from this module, and an element that is defined
// before them finds itself inline and without a height.
import "./playground.css";
import "@hotwired/turbo";
import "turbo-virtual";
import "./go-to.ts";
import { startStatus } from "./status.ts";

startStatus();
