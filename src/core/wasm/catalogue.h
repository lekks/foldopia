// Exhaustive index for profiles A and B without decoys. A whole grid fold hides
// both touching faces permanently. During enumeration we only need the
// original cell and side of each exposed face. The selected path is then
// replayed by the regular layer engine before it can be printed.
namespace catalogue {
static_assert(N == 8 && T == 4);
constexpr int Tutorial = 31;
struct Path {
    uint8_t steps[5], length, orientation;
    bool darkTop;
};
struct Surface {
    uint8_t face[2][N*N]; // cell + 64 for the reverse
};
struct Print {
    uint64_t bits[4]; // front dark, front light, back dark, back light

    bool less(const Print &other) const {
        for (int i = 0; i < 4; ++i) {
            if (bits[i] != other.bits[i]) return bits[i] < other.bits[i];
        }
        return false;
    }
    bool equal(const Print &other) const {
        for (int i = 0; i < 4; ++i) if (bits[i] != other.bits[i]) return false;
        return true;
    }
};

template<int Singles, int Doubles>
struct Entries {
    Path single[Singles], duplex[Doubles];
    int singles, doubles;

    int limit(bool front) const { return front ? Singles : Doubles; }
    const Path &get(int seed, bool front) const { return (front ? single : duplex)[seed-1]; }

    void add(Path path, bool front) {
        if (doubles >= Doubles) __builtin_trap();
        duplex[doubles++] = path;
        if (front) {
            if (singles >= Singles) __builtin_trap();
            single[singles++] = path;
        }
    }

    void shuffle(Rng &rng) {
        if (singles != Singles || doubles != Doubles) __builtin_trap();
        rng.shuffle(single, singles);
        rng.shuffle(duplex, doubles);
    }
};

struct Index {
    static constexpr int Slots = 65536;
    Print keys[Slots];
    uint64_t symmetry[8][64];
    Entries<33, 103> easy;
    Entries<983, 22064> medium;
    bool ready;

    bool insert(const Print &key) {
        uint64_t hash = 0;
        for (auto mask : key.bits) hash = (hash ^ mask) * 0x9e3779b97f4a7c15ULL;
        unsigned i = (hash >> 48);
        while (keys[i].bits[0] || keys[i].bits[2]) {
            if (keys[i].equal(key)) return false;
            i = (i + 1) % Slots;
        }
        keys[i] = key;
        return true;
    }

    // For a front-only print all 16 dark cells must still be visible.
    // The white back may replace any subset of the 16 light cells.
    struct Shortcut { uint64_t dark, light; int length; };
    Shortcut shorter[4096];
    int shortcuts;
    bool whiteShortcut(const Print &p, int length) const {
        for (int i = 0; i < shortcuts; ++i) {
            const auto &s = shorter[i];
            if (s.length < length && s.dark == p.bits[0] && !(s.light & ~p.bits[1])) return true;
        }
        return false;
    }

    void record(const Surface &s, Box box, Path path) {
        Print variants[8]{};
        for (int y = box.y0; y <= box.y1; ++y) for (int x = box.x0; x <= box.x1; ++x) {
            for (int side = 0; side < 2; ++side) {
                int f = s.face[side][y*N+x];
                for (int r = 0; r < 8; ++r)
                    variants[r].bits[2*(f/64) + side] |= symmetry[r][f%64];
            }
        }
        // Both colour assignments first occur on the same path. Give the
        // second a different set of exposed cells, even for symmetric designs.
        Rng orientation{uint32_t(easy.doubles + medium.doubles), 0x4000};
        path.orientation = orientation.index(8);
        for (int color = 0; color < 2; ++color) {
            path.darkTop = color == 0;
            Print key = variants[0];
            for (const Print &p : variants) if (p.less(key)) key = p;
            if (insert(key)) {
                if (path.length < 5 && !key.bits[2]) {
                    for (const Print &p : variants) {
                        if (shortcuts >= 4096) __builtin_trap();
                        shorter[shortcuts++] = {p.bits[0], p.bits[1], path.length};
                    }
                }
                if (color) {
                    int first = path.orientation;
                    for (int i = 1; i < 8; ++i) {
                        int other = (first + i) % 8;
                        if (!variants[first].equal(variants[other])) {
                            path.orientation = other;
                            break;
                        }
                    }
                }
                const bool front = !key.bits[2] && !key.bits[3];
                if (path.length < 4) easy.add(path, front);
                else medium.add(path, front && !whiteShortcut(key, path.length));
            }
            for (auto &p : variants) for (int i = 0; i < 4; i += 2) {
                auto tmp = p.bits[i]; p.bits[i] = p.bits[i+1]; p.bits[i+1] = tmp;
            }
        }
    }

    void visit(const Surface &s, Box box, Path path, int limit) {
        const int remaining = limit - path.length;
        if (box.width() == T && box.height() == T) {
            if (!remaining) record(s, box, path);
            return;
        }
        // By square symmetry start on the left. Moving the longer portion
        // instead of the shorter is equivalent to flipping the result over.
        for (int axis = 0; axis <= (path.length ? 1 : 0); ++axis) {
            int size = axis ? box.height() : box.width();
            int base = axis ? box.y0 : box.x0;
            int other = axis ? box.width() : box.height();
            for (int n = 1; n <= size - T; ++n) {
                if (1 + (size-n > T) + (other > T) > remaining) continue;
                for (int high = 0; high <= (path.length && 2*n < size); ++high) {
                    int c = base + (high ? size-n : n);
                    Box next = box;
                    if (axis) { if (high) next.y1 -= n; else next.y0 += n; }
                    else { if (high) next.x1 -= n; else next.x0 += n; }
                    for (int side = 0; side < 2; ++side) {
                        Surface folded = s;
                        for (int j = 0; j < other; ++j) for (int k = 0; k < n; ++k) {
                            int offset = axis ? box.x0+j : (box.y0+j)*N;
                            int stride = axis ? N : 1;
                            int from = c + (high ? k : -1-k), to = c + (high ? -1-k : k);
                            folded.face[side][offset+stride*to] = s.face[1-side][offset+stride*from];
                        }
                        Path child = path;
                        child.steps[child.length++] = axis*32 + high*16 + c*2 + side;
                        visit(folded, next, child, limit);
                    }
                }
            }
        }
    }

    void build() {
        if (ready) return;
        Surface flat;
        for (int i = 0; i < N*N; ++i) {
            flat.face[0][i] = i;
            flat.face[1][i] = i+64;
            for (int r = 0; r < 8; ++r) {
                int x = i%N, y = i/N;
                if (r & 1) x = N-1-x;
                if (r & 2) y = N-1-y;
                symmetry[r][i] = uint64_t(1) << ((r & 4) ? x*N+y : y*N+x);
            }
        }
        // First occurrence is shortest. Include A paths to exclude them from B.
        for (int length = 2; length <= 5; ++length)
            visit(flat, {0, 0, N-1, N-1}, {}, length);
        Rng rng{719, 0x8000};
        easy.shuffle(rng);
        medium.shuffle(rng);
        // Keep the guide's two half-folds and its illustrated starting edge.
        for (auto &path : easy.single) {
            if (path.length != 2) continue;
            Path guide = path;
            guide.orientation = 4 | 1 | (guide.darkTop ? 0 : 2);
            path = easy.single[Tutorial-1];
            easy.single[Tutorial-1] = guide;
            break;
        }
        ready = true;
    }
};
Index index;

bool select(Search &search, int seed, bool single, bool easy) {
    index.build();
    const Path &path = easy ? index.easy.get(seed, single) : index.medium.get(seed, single);
    // Vary the starting edge while retaining the same symmetry class.
    int orientation = path.orientation;
    const State *m = &search.flat;
    for (int i = 0; i < path.length; ++i) {
        int step = path.steps[i], axis = step >> 5, c = (step >> 1) & 7;
        int side = step & 16 ? 1 : -1;
        if (orientation & (1 << axis)) { c = N-c; side = -side; }
        if (orientation & 4) axis ^= 1;
        Crease line{Line(axis), c, side, !(step & 1)};
        search.folds[i] = {Full, line, m->bounds(), {}, false, 0};
        State &next = search.scratch[i%2];
        apply(*m, search.folds[i], next);
        m = &next;
    }
    search.last = m;
    search.count = path.length;
    return path.darkTop;
}
} // namespace catalogue
