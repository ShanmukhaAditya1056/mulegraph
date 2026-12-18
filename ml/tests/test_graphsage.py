import numpy as np
import scipy.sparse as sp

from graphsage import forward, gradients


def test_backprop_matches_finite_differences():
    """The hand-written gradients of both layers, including the parts that come through neighbours."""
    rng = np.random.default_rng(0)
    n, d, h = 6, 3, 4
    x, y = rng.normal(size=(n, d)), np.array([1, 0, 0, 1, 0, 0])
    a = sp.csr_matrix(np.triu(np.ones((n, n)), 1) * (rng.random((n, n)) < 0.6))
    payers, payees = a.T.tocsr() / 3, a / 3
    w = {'W1': rng.normal(size=(3 * d, h)), 'b1': rng.normal(size=h), 'W2': rng.normal(size=3 * h), 'b2': np.float64(0.1)}

    def loss(weights):
        p = forward(weights, x, payers, payees)[3]
        wt = np.where(y == 1, 2.0, 1.0)
        return -(wt * (y * np.log(p) + (1 - y) * np.log(1 - p))).sum() / wt.sum()

    grads = gradients(w, x, y, payers, payees, 2.0)
    for key in w:
        value = np.atleast_1d(np.array(w[key], dtype=float))
        index = tuple(0 for _ in value.shape)
        step = np.zeros_like(value)
        step[index] = 1e-6
        up = loss({**w, key: (value + step).reshape(np.shape(w[key]))})
        down = loss({**w, key: (value - step).reshape(np.shape(w[key]))})
        assert np.isclose((up - down) / 2e-6, np.atleast_1d(grads[key])[index], rtol=1e-4, atol=1e-8), key
