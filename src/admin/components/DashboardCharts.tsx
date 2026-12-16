import {
  ResponsiveContainer,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from "recharts";

const COLORS = [
  "hsl(228, 87%, 60%)",
  "hsl(262, 90%, 55%)",
  "hsl(180, 70%, 45%)",
  "hsl(38, 92%, 50%)",
];

interface Props {
  organizers: number;
  events: number;
  certificates: number;
  emails: number;
}

const DashboardCharts = ({ organizers, events, certificates, emails }: Props) => {
  const cardData = [
    { name: "Organizers", value: organizers },
    { name: "Events", value: events },
    { name: "Certificates", value: certificates },
    { name: "Emails", value: emails },
  ];

  const hasData = cardData.some((d) => d.value > 0);

  if (!hasData) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-sm text-muted-foreground">
        No platform activity counts to chart yet.
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
      <div className="bg-card border border-border rounded-lg p-5">
        <h2 className="font-semibold mb-4 text-foreground">Platform counts</h2>
        <ResponsiveContainer width="100%" height={280}>
          <BarChart data={cardData}>
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(261, 40%, 25%)" />
            <XAxis dataKey="name" tick={{ fill: "hsl(240, 10%, 65%)", fontSize: 12 }} />
            <YAxis allowDecimals={false} tick={{ fill: "hsl(240, 10%, 65%)", fontSize: 12 }} />
            <Tooltip
              contentStyle={{
                background: "hsl(261, 70%, 18%)",
                border: "1px solid hsl(261, 40%, 25%)",
                borderRadius: 8,
              }}
            />
            <Bar dataKey="value" radius={[8, 8, 0, 0]} fill="hsl(228, 87%, 60%)" />
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="bg-card border border-border rounded-lg p-5">
        <h2 className="font-semibold mb-4 text-foreground">Distribution</h2>
        <ResponsiveContainer width="100%" height={280}>
          <PieChart>
            <Pie data={cardData} dataKey="value" outerRadius={100} label>
              {cardData.map((_, index) => (
                <Cell key={index} fill={COLORS[index % COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={{
                background: "hsl(261, 70%, 18%)",
                border: "1px solid hsl(261, 40%, 25%)",
                borderRadius: 8,
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default DashboardCharts;
