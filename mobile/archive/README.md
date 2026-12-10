# Archived screens

These screens were either never linked from the app's navigation (mostly mock data) or
were replaced by redesigned ones (alert details, the 3-step report flow, the graph canvas).
They live outside `lib/` so they are not built into the app, and `analysis_options.yaml`
excludes this folder. Their imports still point at `../theme.dart` etc.; to bring one
back, move it into `lib/screens/`, rebuild it with `widgets/mg_ui.dart`, and link it
from a live screen.
