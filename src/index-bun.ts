#!/usr/bin/env bun
import { setSiteRuntime } from "./siteRuntime";

setSiteRuntime();
await import("./index");
