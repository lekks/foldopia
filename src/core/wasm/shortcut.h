// Final screen for E-H. Full folds can never recover a buried face.
// Work directly on the two exposed colours at each occupied centroid.
namespace shortcut {
static_assert(S == 12 && N == 8 && T == 4 && Facets == 256);
constexpr int Goal = T*T*4;
struct Spot {
    int16_t x, y;
    uint8_t top, bottom;
    int projection(int axis) const {
        return Crease::value(Line(axis), x, y);
    }
    // A fold never increases distances. The initial diameter is below 256.
    // All reflected centroids stay at 2 mod 4 on each axis.
    int key() const { return ((x & 255)/4)*64 + (y & 255)/4; }
};

struct Sheet {
    Spot spots[Facets];
    uint8_t index[64*64];
};
Sheet sheets[8];

// A separate pass with one diagonal still owed starts on a rectangle.
// Once the diagonal is spent, only straight folds remain.
enum Mode { Any, OneDiagonal, Grid };
bool visit(int count, int left, int &budget, Mode mode) {
    auto &sheet = sheets[left];
    int low[4] = {32767,32767,32767,32767}, high[4] = {-32767,-32767,-32767,-32767};
    int dark = 0, light = 0;
    for (int i = 0; i < count; ++i) {
        const Spot &p = sheet.spots[i];
        if (!left && (p.top != sheet.spots[0].top || p.top + p.bottom != Dark + Light)) return false;
        sheet.index[p.key()] = i;
        dark += p.top == Dark || p.bottom == Dark;
        light += p.top == Light || p.bottom == Light;
        for (int t = 0; t < 4; ++t) {
            int v = p.projection(t);
            low[t] = min(low[t], v);
            high[t] = max(high[t], v);
        }
    }
    if (!left) return floor_cell(high[0])-floor_cell(low[0]) == T-1 &&
                      floor_cell(high[1])-floor_cell(low[1]) == T-1;
    if (mode != Any) {
        int width = floor_cell(high[0])-floor_cell(low[0])+1;
        int height = floor_cell(high[1])-floor_cell(low[1])+1;
        if (width < T || height < T ||
            (width > T) + (height > T) + (mode == OneDiagonal) > left) return false;
    }
    auto *next = sheets[left-1].spots;
    for (int t = 0; t < 4; ++t) {
        if (mode == Grid && t >= Descending) break;
        if (mode == OneDiagonal && left == 1 && t < Descending) continue;
        // The last crease preserves the target's parallel projection.
        if (left == 1 && high[t^1]-low[t^1] != (t < 2 ? 44 : 80)) continue;
        for (int k = (floor_cell(low[t])+1)*S; k < high[t]; k += S) {
            if (!budget) return false;
            --budget;
            // Moving the opposite side gives the same result turned over.
            int side = k-low[t] <= high[t]-k ? -1 : 1;
            const Crease line{Line(t), k/S, side, true};
            const Affine mirror = line.mirror();
            int n = 0, pairs = 0;
            Spot over[Facets/2], under[Facets/2];
            int b[2] = {dark,dark}, w[2] = {light,light};
            for (int i = 0; i < count; ++i) {
                const Spot &p = sheet.spots[i];
                const bool moving = line.moves(p.x, p.y);
                Point pos = mirror.apply(p.x, p.y);
                Spot q{int16_t(pos.x), int16_t(pos.y), p.bottom, p.top};
                int j = sheet.index[q.key()];
                const Spot &r = sheet.spots[j];
                // Check the coordinates because unused index slots may be stale.
                if (j >= count || r.x != q.x || r.y != q.y) {
                    next[n++] = moving ? q : p;
                    continue;
                }
                if (!moving) continue;
                over[pairs] = {r.x,r.y,p.bottom,r.bottom};
                under[pairs++] = {r.x,r.y,r.top,p.top};
                for (int d = 0; d < 2; ++d) {
                    const Spot &out = d ? under[pairs-1] : over[pairs-1];
                    b[d] -= (p.top == Dark || p.bottom == Dark) + (r.top == Dark || r.bottom == Dark)
                            - (out.top == Dark || out.bottom == Dark);
                    w[d] -= (p.top == Light || p.bottom == Light) + (r.top == Light || r.bottom == Light)
                            - (out.top == Light || out.bottom == Light);
                }
                if ((b[0] < Goal || w[0] < Goal) && (b[1] < Goal || w[1] < Goal)) break;
            }
            if (n+pairs < Goal || n+pairs > (Goal << (left-1))) continue;
            for (int d = 0; d < 2; ++d) {
                if (b[d] < Goal || w[d] < Goal) continue;
                for (int i = 0; i < pairs; ++i) next[n+i] = d ? under[i] : over[i];
                Mode child = mode == OneDiagonal && t >= Descending ? Grid : mode;
                if (visit(n+pairs, left-1, budget, child)) return true;
                if (!budget) return false;
            }
        }
    }
    return false;
}

bool found(int length, bool white, bool physical) {
    int budget = 200000;
    for (int depth = 2; depth < length; ++depth) {
        for (int f = 0; f < Facets; ++f) {
            Point p = centroid(f);
            sheets[depth].spots[f] = {int16_t(p.x), int16_t(p.y),
                uint8_t(result[4+paint_offset(f,0)]), uint8_t(white ? Light : result[4+paint_offset(f,1)])};
        }
        if (visit(Facets, depth, budget, Any)) return true;
        if (!budget) {
            // Previous checks covered one diagonal through four moves.
            // Only repeat depth five when the general pass did not finish it.
            if (physical && depth <= 5 && length > 5) {
                if (depth != 5) for (int i = 0; i < Facets; ++i)
                    sheets[5].spots[i] = sheets[depth].spots[i];
                int exhaustive = 0x7fffffff;
                return visit(Facets, 5, exhaustive, OneDiagonal);
            }
            break;
        }
    }
    return false;
}
} // namespace shortcut
