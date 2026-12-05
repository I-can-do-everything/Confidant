# Third-party data notices

Confidant's categorizer is trained in the browser on a corpus (`src/core/corpus.json`) derived from the public datasets below. The derived corpus keeps the description text and a category mapped to Confidant's taxonomy; the mappings are described in [docs/EVALUATION.md](docs/EVALUATION.md). The raw files are not part of this repository: `npm run eval:fetch` downloads them into a gitignored cache.

| Dataset | Copyright | Licence |
|---|---|---|
| [ZeraBooks/transaction-categorization-benchmark](https://github.com/ZeraBooks/transaction-categorization-benchmark) | Copyright (c) 2026 Zera Books Inc. | Data: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Descriptions are used as published; labels were mapped from the benchmark's chart of accounts to Confidant's categories, and accounts with no personal equivalent were left out. |
| [AlwaysAditya/Bank-Statement-Processing-and-Classification-System](https://github.com/AlwaysAditya/Bank-Statement-Processing-and-Classification-System) | Copyright (c) 2026 Aditya Salani | [MIT](https://opensource.org/license/mit) |
| [DeepamRor/Banking-Transaction-Text-Categorization-Dataset](https://github.com/DeepamRor/Banking-Transaction-Text-Categorization-Dataset) | DeepamRor | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [mar1boroman/ExpenseFlow](https://github.com/mar1boroman/ExpenseFlow) | Copyright (c) 2023 Omkar Konnur | [MIT](https://opensource.org/license/mit) |
| [zedensix/opencount](https://github.com/zedensix/opencount) | Copyright (c) 2026 zedensix | [MIT](https://opensource.org/license/mit) |
| [wa1939/athar](https://github.com/wa1939/athar) | Copyright 2026 The Athar Authors. This product includes software developed at the Athar project (https://github.com/wa1939/athar). | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [SpiritSLO-UK/HomeAssistant-expenses-analytics](https://github.com/SpiritSLO-UK/HomeAssistant-expenses-analytics) | HA Finance Intelligence, Copyright 2026 Blaz Peternel | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0) |
| [mahdi1190/opendash](https://github.com/mahdi1190/opendash) | Copyright (c) 2026 Mahdi Ahmed | [MIT](https://opensource.org/license/mit) |

For the MIT-licensed sources, the following permission notice applies to the portions derived from them:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

The Apache 2.0 sources were modified: entries were filtered and their categories mapped to Confidant's taxonomy.
