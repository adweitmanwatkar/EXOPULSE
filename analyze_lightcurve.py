
import lightkurve as lk
import matplotlib.pyplot as plt

search = lk.search_lightcurve("Kepler-90", mission="Kepler")
collection = search.download_all()

lc = collection.stitch().remove_nans()

# Remove long-term stellar variability
flat_lc = lc.flatten(window_length=401)

# Plot original and flattened observations
fig, axes = plt.subplots(2, 1, figsize=(12, 8))

lc.plot(ax=axes[0], label="Original Light Curve")
axes[0].set_title("EXOPULSE - Original Stellar Brightness")

flat_lc.plot(ax=axes[1], label="Flattened Light Curve")
axes[1].set_title("EXOPULSE - Processed Stellar Brightness")

plt.tight_layout()
plt.show()
