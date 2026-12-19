
import lightkurve as lk
import matplotlib.pyplot as plt

# Search for Kepler observations of a target star
search_result = lk.search_lightcurve("Kepler-90", mission="Kepler")

print("Available observations:")
print(search_result)

# Download the first available observation
lc_collection = search_result.download_all()

if lc_collection is None or len(lc_collection) == 0:
    print("No light curve data found.")
else:
    # Combine available observations
    lc = lc_collection.stitch()

    # Remove invalid measurements
    lc = lc.remove_nans()

    # Plot brightness over time
    lc.plot()
    plt.title("EXOPULSE - Kepler-90 Light Curve")
    plt.ylabel("Normalized Brightness")
    plt.xlabel("Time (Days)")
    plt.show()

