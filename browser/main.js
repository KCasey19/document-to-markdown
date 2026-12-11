import "../static/style.css";
import { initializeConverter } from "../static/converter-ui.js";
import { convertDocument } from "./convert.js";

initializeConverter(convertDocument);
