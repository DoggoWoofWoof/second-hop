# Second Hop

[Open the public walkthrough](https://doggowoofwoof.github.io/second-hop/).

The trained run starts with the full corpus of the selected benchmark setting. The brighter, draggable nodes and their edges show that question’s candidate graph. Building the pool fades out the other corpus nodes and replays the recorded seed expansion. Inputs, model scores and rankings use the same pool throughout. The Walk lab is a configurable PageRank experiment; its results are separate from the trained checkpoints.

- [MetaQA: seven cast members](https://doggowoofwoof.github.io/second-hop/?case=yglesias-cast#run-ranking) and [nine films](https://doggowoofwoof.github.io/second-hop/?case=ashby-films#run-ranking). Click a correct result to see the typed path.
- [2WikiMultihopQA: two directors’ birthdays](https://doggowoofwoof.github.io/second-hop/?case=director-birthdays#run-models). One gold passage moves from rank 6 in the MLP to rank 4 in the GNN.

The static data was exported using the research repository’s original candidate construction, feature code and J5 `p@swa` weights for `zrc` (MLP) and `zsp` (one graph message pass). The Wikipedia examples use the B1 benchmark settings; MetaQA uses the canonical movie graph and its original typed-chain inputs. Exported Wikipedia scores were checked against the saved runs. An archived MetaQA query was used to check pool and feature reconstruction before scoring the two featured queries.

The Inputs inspector exports raw and standardized feature values and full-pool scores with one block masked at a time. The independent RRF term stays in the model when the search block is masked. The Models inspector can turn off the GNN’s propagation for the whole pool or remove a single neighbour’s incoming edges for the selected candidate. Neither intervention rebuilds the candidate pool. Model scores are ranking scores, not probabilities.

[Research protocol](https://github.com/DoggoWoofWoof/MLPvsGNN/blob/f30a9e421d30881936ceada05cd792809e1c652a/docs/B1B_MODELS_ON_HIPPORAG2.md) · [Dataset and passage credits](assets/passages/sources.txt)

## The one page

The home page is the tour. It opens on a landing: a question types itself, and the link from a search seed to the passage that holds the answer lights up. Scrolling from there pins one wide graph (the same live graph as the explorer) and steps through seven chapters on it: follow the thread, shrink the haystack, meet the rankers, swap the links, the race, the leaderboard, and a last chapter that hands the graph over. Each chapter changes what the graph shows or lays a chart over it; the old side panel is the Details drawer, and the Trained run, Explore links and Walk lab modes are all still there. The captions read the trained run on screen; the charts replay the recorded tables of the tour (rankers on 2Wiki, HotpotQA and MuSiQue), and nothing is retrained or recomputed in the browser.

Each chapter also has its own page in [`tour/`](tour/) for a slower read ([thread](https://doggowoofwoof.github.io/second-hop/tour/thread.html), [haystack](https://doggowoofwoof.github.io/second-hop/tour/haystack.html), [rankers](https://doggowoofwoof.github.io/second-hop/tour/rankers.html), [swap](https://doggowoofwoof.github.io/second-hop/tour/swap.html), [race](https://doggowoofwoof.github.io/second-hop/tour/race.html), [leaderboard](https://doggowoofwoof.github.io/second-hop/tour/leaderboard.html), [about the numbers](https://doggowoofwoof.github.io/second-hop/tour/about.html)); `tour/index.html` now forwards to the landing. The whole site uses one header and footer, one set of fonts and colours (the tour pages read the explorer's from `assets/`), and the same four link names and line styles (Hyperlinks, Rule links, Entity links, Neighbour links). The page and the tour pages open on the same six questions, and a link from one to the other carries the question you are on (`?case=` on the page, `?q=` in the tour pages). Explorer links such as `?case=yglesias-cast#run-ranking` still open the graph on that step.

To run the site locally, serve this directory over HTTP, for example with `python -m http.server 8000`.
