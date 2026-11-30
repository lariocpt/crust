export const libarchiveSources = [
  "archive_acl", "archive_check_magic", "archive_cmdline", "archive_cryptor",
  "archive_digest", "archive_entry", "archive_entry_copy_stat",
  "archive_entry_link_resolver", "archive_entry_sparse", "archive_entry_stat",
  "archive_entry_strmode", "archive_entry_xattr", "archive_hmac", "archive_match",
  "archive_options", "archive_pack_dev", "archive_parse_date", "archive_pathmatch",
  "archive_ppmd7", "archive_random", "archive_rb", "archive_read",
  "archive_read_add_passphrase", "archive_read_append_filter",
  "archive_read_data_into_fd", "archive_read_disk_entry_from_file",
  "archive_read_disk_posix", "archive_read_disk_set_standard_lookup",
  "archive_read_extract", "archive_read_extract2", "archive_read_open_fd",
  "archive_read_open_file", "archive_read_open_filename", "archive_read_open_memory",
  "archive_read_set_format", "archive_read_set_options",
  "archive_read_support_filter_gzip", "archive_read_support_filter_program",
  "archive_read_support_format_empty", "archive_read_support_format_raw",
  "archive_read_support_format_tar", "archive_string", "archive_string_sprintf",
  "archive_time", "archive_util", "archive_version_details", "archive_virtual",
  "archive_write", "archive_write_disk_posix", "archive_write_disk_set_standard_lookup",
  "archive_write_open_fd", "archive_write_open_file", "archive_write_open_filename",
  "archive_write_open_memory", "archive_write_add_filter",
  "archive_write_add_filter_b64encode", "archive_write_add_filter_by_name",
  "archive_write_add_filter_bzip2", "archive_write_add_filter_compress",
  "archive_write_add_filter_grzip", "archive_write_add_filter_gzip",
  "archive_write_add_filter_lrzip", "archive_write_add_filter_lz4",
  "archive_write_add_filter_lzop", "archive_write_add_filter_none",
  "archive_write_add_filter_program", "archive_write_add_filter_uuencode",
  "archive_write_add_filter_xz", "archive_write_add_filter_zstd",
  "archive_write_set_format", "archive_write_set_format_7zip",
  "archive_write_set_format_ar", "archive_write_set_format_by_name",
  "archive_write_set_format_cpio", "archive_write_set_format_cpio_binary",
  "archive_write_set_format_cpio_newc", "archive_write_set_format_cpio_odc",
  "archive_write_set_format_filter_by_ext", "archive_write_set_format_gnutar",
  "archive_write_set_format_iso9660", "archive_write_set_format_mtree",
  "archive_write_set_format_pax", "archive_write_set_format_raw",
  "archive_write_set_format_shar", "archive_write_set_format_ustar",
  "archive_write_set_format_v7tar", "archive_write_set_format_warc",
  "archive_write_set_format_xar", "archive_write_set_format_zip",
  "archive_write_set_options", "archive_write_set_passphrase", "filter_fork_posix",
  "xxhash",
] as const;

export interface SourceEvidence {
  path: string;
  sha256: string;
  text: string;
}
const targets = ["linux-x64", "linux-arm64", "darwin-x64", "darwin-arm64"];
const definition = (name: string) => `inputs/scripts/build/deps/${name}.ts`;

export function sourceScope(inputs: SourceEvidence[]) {
  const byPath = new Map(inputs.map((entry) => [entry.path, entry]));
  const binding = (path: string) => {
    const entry = byPath.get(path);
    return { path, sha256: entry?.sha256, state: entry ? "collected" : "missing" };
  };
  const libarchive = byPath.get(definition("libarchive"));
  const match = libarchive?.text.match(/const SOURCES = \[([\s\S]*?)\];/);
  const declared = match ? [...match[1].matchAll(/"([^"]+)"/g)].map((row) => row[1]) : [];
  const expected = [...libarchiveSources].sort();
  const scopeMatches = declared.length === expected.length &&
    [...declared].sort().every((name, index) => name === expected[index]);
  const sourceFiles = libarchiveSources.map((name) =>
    binding(`inputs/evidence/libarchive/libarchive/${name}.c`));
  const mapping = [
    {
      component: "libuv-library", inputs: [definition("libuv")],
      condition: "Definition enables the library for cfg.windows only; the four release targets are POSIX.",
    },
    {
      component: "libuv-copied-headers",
      inputs: ["inputs/evidence/src/jsc/bindings/libuv/README.md"],
      condition: "POSIX stub-generation headers have a separate upstream pin bb706f5fe71827f667f0bce532e95ce0698a498d.",
    },
    {
      component: "sqlite", inputs: [definition("sqlite"), "inputs/evidence/sqlite-header.txt"],
      condition: "cfg.staticSqlite controls compilation; source comments describe Linux/Windows default and macOS system dlopen.",
    },
    {
      component: "nodejs-headers",
      inputs: [definition("nodejs-headers"), "inputs/evidence/scripts/build/ci-images/spec.ts"],
      condition: "cfg.nodejsVersion selects headers; default pin is in ci-images/spec.ts. Build kind none; uv/openssl headers removed.",
    },
    {
      component: "libarchive", inputs: [definition("libarchive")],
      condition: "SOURCES lists direct-build C inputs, including potentially dead code; cfg.windows adds a separate list.",
    },
    {
      component: "webkit", inputs: [definition("webkit")],
      condition: "Build definition alone does not enumerate retained JavaScriptCore/WTF/bmalloc code or complete notices.",
    },
  ].map((row) => ({
    component: row.component,
    evidence: row.inputs.map(binding),
    sourceCondition: row.condition,
    interpretation: "review hint from pinned source; not evaluated configuration or artifact inclusion",
    targets: Object.fromEntries(targets.map((target) => [target, "unknown"])),
    reviewRequired: true,
  }));
  return {
    status: "draft-unapproved",
    libarchive: {
      definition: binding(definition("libarchive")),
      scopeMatchesPinnedDefinition: scopeMatches,
      sourceFiles,
      collectedSources: sourceFiles.filter((row) => row.state === "collected").length,
      warning: "POSIX SOURCES .c inventory only; headers, patches, generated inputs, embedded notices, and retained code still require review.",
    },
    nativeTargetEvidence: mapping,
    remainingReview: [
      "Complete WebKit JavaScriptCore/WTF/bmalloc source-level copyright, license, exception and NOTICE traversal.",
      "Resolve libbase64, uucode, TigerBeetle Windows IO and LLVM __cxa_thread_atexit source identity/applicability.",
      "Traverse libarchive headers, included code and patches; source acquisition is not notice sufficiency.",
      "Bind actual compiler configuration, source tree and release artifacts for each target.",
    ],
  };
}
