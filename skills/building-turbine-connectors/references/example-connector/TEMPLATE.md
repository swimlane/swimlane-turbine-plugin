# Example connector template

A small connector you copy and rename. It has one API-key asset and two actions:
`search_items` (path, query and JSON body) and `download_file` (returns a file).
Delete this file after you copy the folder.

## Replace before you build

| Where | Replace |
| --- | --- |
| Folder name | `t_<vendor>_<product>` |
| `connector/connector.yaml` | `name`, `title`, `description`, `vendor`, `product`, `author`, `keywords`, `license`, `homepage`, `bugs`, `repository`, `meta.imageRepository` |
| `connector/config/assets/apikey.yaml` | the `url` default, and the header name in `meta.security.name` |
| `connector/config/actions/*.yaml` | endpoints, inputs and output schemas for the real API |
| `data/*.json` | sample inputs for the real API |
| `docs/` | the real overview, setup steps and changelog |

## Logo

The template ships without a logo. Add your own `image/logo.png`: PNG, 1:1, at least 200x200 pixels.
`tsdk connector build` reads that file, so a build fails without it.

## Secrets

`data/asset.json` holds a placeholder key. Before you put a real key in it, add `data/asset.json`
to `.gitignore`, and never commit it.
