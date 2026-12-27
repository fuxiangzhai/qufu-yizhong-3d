// Orthographic CPU baker for the static campus. Coordinates use Blender axes.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <vector>
using namespace std;
struct Point {
    float x, y, z;
};
struct Face {
    Point p[3];
};
template <class Fn> inline void raster(Point a, Point b, Point c, int w, int h, Fn fragment) {
    float ax = b.x - a.x, ay = b.y - a.y, bx = c.x - a.x, by = c.y - a.y;
    const float area = ax * by - ay * bx;
    if (abs(area) < 1e-6f)
        return;
    int x1 = max(0, (int)ceil(min({a.x, b.x, c.x}))), x2 = min(w - 1, (int)floor(max({a.x, b.x, c.x})));
    int y1 = max(0, (int)ceil(min({a.y, b.y, c.y}))), y2 = min(h - 1, (int)floor(max({a.y, b.y, c.y})));
    float u0 = by / area, v0 = -ay / area;
    for (int y = y1; y <= y2; ++y) {
        for (int x = x1; x <= x2; ++x) {
            float u = (x - a.x) * u0 - (y - a.y) * bx / area, v = (x - a.x) * v0 + (y - a.y) * ax / area;
            if (u >= -.00005f && v >= -.00005f && u + v <= 1.00005f)
                fragment(y * w + x, a.z + u * (b.z - a.z) + v * (c.z - a.z));
        }
    }
}
extern "C" void project(const Face *faces, int n, float *depth, int w, int h, float x0, float y0,
                        float scale, float sx, float sy) {
    auto screen = [&](Point p) -> Point {
        return {(p.x - x0 - p.z * sx) * scale - .5f, (p.y - y0 - p.z * sy) * scale - .5f, p.z};
    };
    for (int i = 0; i < n; i++) {
        auto t = faces[i].p;
        if (max({t[0].z, t[1].z, t[2].z}) < .06f)
            continue;
        raster(screen(t[0]), screen(t[1]), screen(t[2]), w, h,
               [&](int j, float z) { depth[j] = max(depth[j], z); });
    }
}
extern "C" void atlas(const Face *faces, const uint8_t *color, int n, uint8_t *rgba, int w, int h) {
    vector<float> depth(w * h, -1000);
    for (int i = 0; i < n; i++) {
        auto t = faces[i].p;
        raster(t[0], t[1], t[2], w, h, [&](int j, float z) {
            if (z > depth[j]) {
                depth[j] = z;
                for (int k = 0; k < 3; k++)
                    rgba[4 * j + k] = color[3 * i + k];
                rgba[4 * j + 3] = 255;
            }
        });
    }
}
// Sample low horizontal surfaces and tag capsule obstructions. The reader
// uses a conservative clearance radius, so even sub-pixel fences stop motion.
extern "C" void walk(const Face *faces, const uint8_t *kind, int n, float *ground, uint8_t *wall, int w,
                     int h, float x0, float y0, float scale) {
    auto screen = [&](Point p) -> Point {
        return {(p.x - x0) * scale - .5f, (p.y - y0) * scale - .5f, p.z};
    };
    for (int i = 0; i < n; i++) {
        auto t = faces[i].p;
        float lo = min({t[0].z, t[1].z, t[2].z}), hi = max({t[0].z, t[1].z, t[2].z});
        if (lo > 2.7 || hi < -.48 || kind[i] == 3)
            continue;
        Point a = screen(t[0]), b = screen(t[1]), c = screen(t[2]);
        float delta = max(abs(b.x - a.x), abs(b.y - a.y));
        if ((hi - lo < .005f || kind[i] == 2) && hi < 1.21f) {
            raster(a, b, c, w, h, [&](int j, float z) {
                if (z > ground[j])
                    ground[j] = z;
                if (kind[i] == 1)
                    wall[j] |= 2;
                if (kind[i] == 2)
                    wall[j] |= 4;
            });
        }
        if (hi < .395f || lo > 2.08f || kind[i] == 1 || (hi < 1.20f && kind[i] == 2))
            continue;
        if (hi - lo < .01f) {
            if (hi < 1.2f && kind[i] != 4)
                continue;
            raster(a, b, c, w, h, [&](int j, float z) { wall[j] |= 1; });
        }
        if (hi - lo < .04f)
            continue;
        for (int k = 0; k < 3; k++) {
            Point u = screen(t[k]), v = screen(t[(k + 1) % 3]);
            int steps = max(1, (int)ceil(max(abs(v.x - u.x), abs(v.y - u.y)) * 1.3f));
            for (int j = 0; j <= steps; j++) {
                float f = (float)j / steps;
                float z = u.z + f * (v.z - u.z);
                if (z < .39f || z > 2.08f)
                    continue;
                int x = (int)round(u.x + f * (v.x - u.x)), y = (int)round(u.y + f * (v.y - u.y));
                if (x >= 0 && x < w && y >= 0 && y < h)
                    wall[y * w + x] |= 1;
            }
        }
    }
}
extern "C" void terrain(const Face *faces, const uint8_t *rgb, int n, float *depth, uint8_t *rgba,
                        int w) {
    auto screen = [&](Point p) -> Point {
        return {(p.x + 292) * w / 640.f - .5f, (p.y + 50) * w / 640.f - .5f, p.z};
    };
    for (int i = 0; i < n; i++) {
        auto a = faces[i].p;
        raster(screen(a[0]), screen(a[1]), screen(a[2]), w, w, [&](int j, float z) {
            if (z <= depth[j])
                return;
            depth[j] = z;
            for (int k = 0; k < 3; k++)
                rgba[4 * j + k] = rgb[3 * i + k];
            rgba[4 * j + 3] = clamp((int)round(z * 4) + 2, 1, 255);
        });
    }
}
