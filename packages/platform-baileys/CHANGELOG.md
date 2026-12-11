# Changelog
All notable changes to this project will be documented in this file.

# [2.0.0](https://github.com/NedcloarBR/NestWhats/compare/platform-baileys-v1.1.0...platform-baileys-v2.0.0) - (2026-12-11)

## Features

- **platform-baileys:** Add buttons, group statuses and group history ([33abccd](https://github.com/NedcloarBR/NestWhats/commit/33abccd7d01e6ab6649c26128e80c1c208fb8979))

## Bug Fixes

- **platform-baileys:** Retry baileys 500 errors instead of stopping ([aa9447f](https://github.com/NedcloarBR/NestWhats/commit/aa9447fc80379e215bdad6f0a0d499798360aec5))

## Refactor

- **[breaking]** **platform-baileys:** Depend on the unscoped baileys package ([146695f](https://github.com/NedcloarBR/NestWhats/commit/146695f937b6811d320ec36956dd2a94af58dbb8))
  - **BREAKING CHANGE:** the peer dependency is now `baileys@^7.2.0` instead of
`@whiskeysockets/baileys`, and the published types import from `baileys`.
Install `baileys` and import its types from it; sessions carry over.

# [1.1.0](https://github.com/NedcloarBR/NestWhats/compare/platform-baileys-v1.0.0...platform-baileys-v1.1.0) - (2026-12-08)

## Features

- **platform-baileys:** Update baileys to 7.1.1 and add auth stores ([3130bc9](https://github.com/NedcloarBR/NestWhats/commit/3130bc9ec46b9c4879071a3b7f262f660b2f5d99))

## Bug Fixes

- **release:** Resolve biome through yarn in the release hooks ([1e65743](https://github.com/NedcloarBR/NestWhats/commit/1e65743fdd8e635d51bfd5d9fb8bd81f885d2112))
- **docs:** Match the repository name casing in every URL ([032fdff](https://github.com/NedcloarBR/NestWhats/commit/032fdffcfebc8ac11611392009bfaeb1296ab4a9))

# [1.0.0]
(https://github.com/NedcloarBR/NestWhats/tree/platform-baileys-v1.0.0) - (2026-09-09)

## Features

- **platform-baileys:** Add the Baileys adapter ([bdd8556](https://github.com/NedcloarBR/NestWhats/commit/bdd8556fa6ad6fb47168be52c5354d1a46596088))

# Changelog

All notable changes to this project will be documented in this file.
