// 1. DATA SOURCES

const GEO_URL = "vn-provinces-34.json";
const CSV_URL = "VN_34Provides.csv";


// 2. SVG CONFIGURATION

const svg = d3.select("#map");

const width = 850;
const height = 540;

svg.attr("viewBox", `0 0 ${width} ${height}`);

const tooltip = d3.select("#tooltip");


// 3. COLOR CONFIGURATION

const colors = d3.schemeBlues[7];

const noDataColor = "#cbd5e1";


// 4. GLOBAL VARIABLES

let geoData;
let provinceData;
let colorScale;

let currentMetric = "density";

let provincePaths;


// 5. METRIC CONFIGURATION

const metricConfig = {

    density: {
        field: "density",
        title: "Population Density",
        subtitle: "People per square kilometer",
        unit: "people/km²"
    },

    area: {
        field: "area",
        title: "Province Area",
        subtitle: "Geographical area in square kilometers",
        unit: "km²"
    },

    population: {
        field: "population",
        title: "Population",
        subtitle: "Total population",
        unit: "people"
    },

    grdp: {
        field: "grdp",
        title: "GRDP",
        subtitle: "Gross Regional Domestic Product",
        unit: "billion VND"
    }

};


// 6. HELPER FUNCTIONS


// Normalize province names

function normalizeName(name) {

    return String(name || "")

        .normalize("NFD")

        .replace(/[\u0300-\u036f]/g, "")

        .replace(/đ/g, "d")

        .replace(/Đ/g, "D")

        .toLowerCase()

        .replace(/^(tinh|thanh pho|tp)\s+/g, "")

        .replace(/\s+/g, " ")

        .trim();

}


// Get province name from GeoJSON

function getProvinceName(feature) {

    const p = feature.properties || {};

    return (

        p.province ||

        p.Province ||

        p.name ||

        p.NAME_1 ||

        p.ten_tinh ||

        p.ten ||

        p.Ten ||

        p.Name ||

        p.NAME ||

        String(feature.id ?? "Unknown province")

    );

}


// Convert CSV values to valid numbers

function parseNumber(value) {

    if (value === undefined || value === null) {
        return null;
    }

    const text = String(value).trim();

    if (text === "") {
        return null;
    }

    const result = Number(text.replace(/,/g, ""));

    return Number.isFinite(result) && result >= 0
        ? result
        : null;

}


// Format numeric values

function formatNumber(value) {

    if (value === null || !Number.isFinite(value)) {
        return "No data";
    }

    return d3.format(",.1f")(value);

}


// Get province record

function getProvinceRecord(feature) {

    return feature.properties?.data || null;

}


// 7. LOAD DATA

async function loadData() {

    try {

        const [geo, rows] = await Promise.all([

            d3.json(GEO_URL),

            d3.csv(CSV_URL)

        ]);


        // Validate GeoJSON

        if (!geo || !Array.isArray(geo.features)) {

            throw new Error("Invalid GeoJSON FeatureCollection");

        }


        // Inspect data

        console.log("GeoJSON features:", geo.features.length);

        console.log("CSV records:", rows.length);

        console.log("CSV headers:", rows.columns);

        console.table(rows.slice(0, 5));


        geoData = geo;


        // 8. PREPARE CSV DATA

        provinceData = new Map();


        rows.forEach(row => {

            const name = String(row.Province || "").trim();

            const normalizedName = normalizeName(name);


            const record = {

                name: name,

                population: parseNumber(row.Population),

                area: parseNumber(row.Area_km2),

                density: parseNumber(
                    row.Population_Density_people_per_km2
                ),

                grdp: parseNumber(row.GRDP_billion_VND),

                year: parseNumber(row.Data_Year)

            };


            if (normalizedName) {

                if (provinceData.has(normalizedName)) {

                    console.warn("Duplicate province:", name);

                }

                provinceData.set(normalizedName, record);

            }

        });


        // 9. JOIN GEOJSON WITH CSV

        let matched = 0;

        let unmatched = [];

        const matchedNames = new Set();


        geoData.features.forEach(feature => {

            const name = getProvinceName(feature);

            const key = normalizeName(name);

            const record = provinceData.get(key) || null;


            feature.properties = feature.properties || {};

            feature.properties.data = record;


            if (record) {

                matched++;

                matchedNames.add(key);

            } else {

                unmatched.push(name);

            }

        });


        // Find CSV records not represented in GeoJSON

        const csvUnmatched = [...provinceData.keys()]

            .filter(name => !matchedNames.has(name));


        console.log("Matched provinces:", matched);

        console.log("Unmatched GeoJSON provinces:", unmatched);

        console.log("CSV provinces not matched:", csvUnmatched);


        console.log("Expected CSV records:", 34);

        console.log("Actual CSV records:", rows.length);


        // Update statistics

        d3.select("#provinceCount")
            .text(geoData.features.length);

        d3.select("#matchedCount")
            .text(`${matched}/${geoData.features.length}`);


        // Inspect matched data

        console.table(

            geoData.features.map(feature => {

                const record = getProvinceRecord(feature);

                return {

                    province: getProvinceName(feature),

                    matched: record !== null,

                    population: record?.population,

                    area: record?.area,

                    density: record?.density,

                    grdp: record?.grdp

                };

            })

        );


        // Stop if matching is incomplete

        if (matched !== 34 || rows.length !== 34) {

            console.warn(
                "WARNING: Expected 34 matching provinces. Check GeoJSON names and CSV names."
            );

        }


        // 10. CREATE MAP

        drawMap();


        // 11. INITIAL ENCODING

        updateMap("density");


        // 12. DROPDOWN INTERACTION

        d3.select("#metricSelect")

            .on("change", function() {

                currentMetric = this.value;

                updateMap(currentMetric);

            });


        // 13. SEARCH PROVINCE

        setupProvinceSearch();


    } catch (error) {

        console.error("Error loading map data:", error);

        d3.select("#mapContainer")

            .append("p")

            .attr("class", "error-message")

            .text("Unable to load map data. Check the CSV and GeoJSON files.");

    }

}


// 14. CREATE GEOGRAPHIC PROJECTION

function drawMap() {


    // Fit Vietnam inside SVG

    const projection = d3.geoMercator()

        .fitExtent(

            [[20, 20], [width - 20, height - 20]],

            geoData

        );


    // Convert coordinates to SVG paths

    const path = d3.geoPath()

        .projection(projection);


    // Draw provinces

    provincePaths = svg.selectAll(".province")

        .data(geoData.features)

        .join("path")

        .attr("class", "province")

        .attr("d", path)

        .attr("fill", noDataColor);


    // Province interaction

    provincePaths


        // Mouse enters province

        .on("mouseenter", function(event, d) {

            const record = getProvinceRecord(d);

            const config = metricConfig[currentMetric];

            const value = record
                ? record[currentMetric]
                : null;


            tooltip

                .style("display", "block")

                .html(`

                    <strong>${getProvinceName(d)}</strong>

                    <br>

                    ${config.title}:

                    ${formatNumber(value)}

                    <br>

                    Unit: ${config.unit}

                    <br>

                    Year: ${record?.year ?? "No data"}

                `);


            d3.select(this)

                .raise()

                .attr("stroke", "#0f172a")

                .attr("stroke-width", 2);

        })


        // Mouse moves

        .on("mousemove", function(event) {

            const [x, y] = d3.pointer(

                event,

                document.getElementById("mapContainer")

            );


            const container = document

                .getElementById("mapContainer");


            const tooltipNode = tooltip.node();

            const maxX = container.clientWidth
                - tooltipNode.offsetWidth - 5;

            const maxY = container.clientHeight
                - tooltipNode.offsetHeight - 5;


            tooltip

                .style("left", `${Math.max(5, Math.min(x + 15, maxX))}px`)

                .style("top", `${Math.max(5, Math.min(y - 15, maxY))}px`);

        })


        // Mouse leaves province

        .on("mouseleave", function() {

            tooltip.style("display", "none");


            d3.select(this)

                .attr("stroke", "white")

                .attr("stroke-width", 0.65);

        });

}


// 15. UPDATE MAP COLOR

function updateMap(metric) {


    if (!metricConfig[metric]) {

        console.error("Invalid metric:", metric);

        return;

    }


    currentMetric = metric;

    const config = metricConfig[metric];


    // Get valid values

    const values = geoData.features

        .map(feature => {

            const record = getProvinceRecord(feature);

            return record ? record[metric] : null;

        })

        .filter(value =>

            value !== null && Number.isFinite(value)

        );


    if (values.length === 0) {

        console.warn("No valid values for:", metric);

        return;

    }


    // Calculate minimum and maximum

    const minValue = d3.min(values);

    const maxValue = d3.max(values);


    // Create quantized color scale

    colorScale = d3.scaleQuantize()

        .domain([minValue, maxValue])

        .range(colors);


    // Update map title

    d3.select("#mapTitle")

        .text(config.title);


    d3.select("#mapSubtitle")

        .text(config.subtitle);


    // Update province colors

    provincePaths

        .transition()

        .duration(500)

        .attr("fill", feature => {

            const record = getProvinceRecord(feature);

            const value = record
                ? record[metric]
                : null;


            if (value === null || !Number.isFinite(value)) {

                return noDataColor;

            }

            return colorScale(value);

        });


    // Update legend

    updateLegend(metric, config.unit);


    console.log("Current metric:", metric);

    console.log("Minimum:", minValue);

    console.log("Maximum:", maxValue);

}


// 16. CREATE DYNAMIC LEGEND

function updateLegend(metric, unit) {


    const legend = d3.select("#legend");

    legend.selectAll("*").remove();


    if (!colorScale) return;


    const ranges = colorScale.range();


    // Create color categories

    ranges.forEach(color => {

        const extent = colorScale.invertExtent(color);

        const lower = extent[0];

        const upper = extent[1];


        const item = legend

            .append("div")

            .attr("class", "legend-item");


        item.append("div")

            .attr("class", "legend-color")

            .style("background-color", color);


        item.append("span")

            .text(

                `${formatNumber(lower)} – ${formatNumber(upper)} ${unit}`

            );

    });


    // No data category

    const missing = legend

        .append("div")

        .attr("class", "legend-item");


    missing.append("div")

        .attr("class", "legend-color")

        .style("background-color", noDataColor);


    missing.append("span")

        .text("No data");

}


// 17. SEARCH PROVINCE

function setupProvinceSearch() {


    const searchInput = d3.select("#provinceSearch");


    if (searchInput.empty()) {

        console.warn("Province search input not found.");

        return;

    }


    searchInput.on("input", function() {

        const query = normalizeName(this.value);


        // Reset if search is empty

        if (!query) {

            provincePaths

                .attr("opacity", 1)

                .attr("stroke", "white")

                .attr("stroke-width", 0.65);

            return;

        }


        const matchedFeatures = geoData.features.filter(feature =>

            normalizeName(getProvinceName(feature)).includes(query)

        );


        provincePaths

            .attr("opacity", feature =>

                normalizeName(getProvinceName(feature))
                    .includes(query) ? 1 : 0.2

            )

            .attr("stroke", feature =>

                normalizeName(getProvinceName(feature))
                    .includes(query) ? "#ef4444" : "white"

            )

            .attr("stroke-width", feature =>

                normalizeName(getProvinceName(feature))
                    .includes(query) ? 2 : 0.65

            );


        if (matchedFeatures.length === 0) {

            console.log("Province not found:", this.value);

        } else {

            console.log("Found provinces:", matchedFeatures.map(
                getProvinceName
            ));

        }

    });

}


// 18. START PROGRAM

loadData();
