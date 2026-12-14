import { describe, expect, it } from 'vitest';
import { bilinear, dilate, parseColor, rasterize } from './smooth';

describe('smooth map', () => {
  it('parses hex and rgba colours', () => {
    expect(parseColor('#b3261e')).toEqual([179, 38, 30, 255]);
    expect(parseColor('rgba(255, 255, 255, 0.22)')).toEqual([255, 255, 255, 56]);
  });

  // 2 x 2 grid (rows = latitude), values at cell centres
  const f = new Float32Array([0, 10, 20, 30]); // row 0: 0, 10; row 1: 20, 30

  it('interpolates bilinearly between cell centres', () => {
    expect(bilinear(f, 2, 2, 0, 0)).toBe(0);
    expect(bilinear(f, 2, 2, 1, 1)).toBe(30);
    expect(bilinear(f, 2, 2, 0.5, 0)).toBe(5);
    expect(bilinear(f, 2, 2, 0.5, 0.5)).toBe(15);
    expect(bilinear(f, 2, 2, 0.25, 0.75)).toBeCloseTo(17.5);
  });

  it('ignores missing cells and returns NaN with no valid neighbour', () => {
    const g = new Float32Array([0, NaN, 20, NaN]);
    expect(bilinear(g, 2, 2, 0.5, 0)).toBe(0); // only the valid left cell counts
    expect(bilinear(g, 2, 2, 0, 0.5)).toBe(10);
    expect(Number.isNaN(bilinear(new Float32Array([NaN, NaN, NaN, NaN]), 2, 2, 0.5, 0.5))).toBe(true);
    expect(Number.isNaN(bilinear(f, 2, 2, -3, -3))).toBe(true); // outside the grid
  });

  it('grows valid data into missing neighbours, pass by pass', () => {
    const g = new Float32Array([4, NaN, NaN, 8, NaN, NaN]); // 2 rows x 3 cols
    const one = dilate(g, 2, 3, 1);
    expect(Array.from(one)).toEqual([4, 6, NaN, 8, 6, NaN]);
    const two = dilate(g, 2, 3, 2);
    expect(two[2]).toBe(6);
    expect(two[5]).toBe(6);
  });

  it('never fills a land cell that has no data, only cells outside the grid', () => {
    const g = new Float32Array([4, NaN, NaN, 8, NaN, NaN]); // 2 rows x 3 cols
    const fillable = new Uint8Array([0, 0, 1, 0, 1, 1]); // cell 1 is land without data
    const d = dilate(g, 2, 3, 2, fillable);
    expect(Number.isNaN(d[1])).toBe(true);
    expect(d[4]).toBe(6);
    expect(d[2]).toBe(6); // reached on the second pass via cell 4 (cell 5 too)
  });

  it('leaves pixels of blank cells transparent', () => {
    const g = new Float32Array([0, 0, 0, 0]);
    const blank = new Uint8Array([0, 1, 0, 0]);
    // 2 x 1 raster over row 0: pixel 0 -> col 0, pixel 1 -> col 1 (blank)
    const px = rasterize(g, 2, 2, 2, 1, { col0: -0.5, dcol: 1, row0: -0.5, drow: 1 }, () => [9, 9, 9, 255], blank);
    expect(Array.from(px)).toEqual([9, 9, 9, 255, 0, 0, 0, 0]);
  });

  it('paints pixels by interpolated value and leaves no-data transparent', () => {
    const g = new Float32Array([0, 100, NaN, NaN]);
    // 4 x 1 raster across the first row: x pixel centre -> col in [0, 1]
    const px = rasterize(g, 2, 2, 4, 1, { col0: -0.5 / 3, dcol: 1 / 3, row0: -0.5, drow: 1 }, (v) => (v < 50 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    expect(Array.from(px.slice(0, 4))).toEqual([255, 0, 0, 255]);
    expect(Array.from(px.slice(12, 16))).toEqual([0, 0, 255, 255]);
    const none = rasterize(g, 2, 2, 1, 1, { col0: -0.5, dcol: 1, row0: 0.5, drow: 1 }, () => [1, 1, 1, 255]);
    expect(Array.from(none)).toEqual([0, 0, 0, 0]);
  });
});
