package vn.edu.uet.booking;

import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.SingleConnectionDataSource;
import vn.edu.uet.booking.mail.MailConfiguration;

/** Standalone experiment entry point. Does not start Spring Boot, HTTP or workers. */
public final class BestFitExperiment {
    private record Request(int id, Instant start, Instant end, int size, String type) {}
    private record Sample(List<Map<String,Object>> first, List<Map<String,Object>> best,
                          long filterNs, long facadeNs) {}

    public static void main(String[] args) throws Exception {
        long seed=Long.parseLong(args[0]);
        LocalDate day=LocalDate.parse(args[1]);
        int days=Integer.parseInt(args[2]), count=Integer.parseInt(args[3]);
        int rounds=Integer.parseInt(args[4]), warmup=Integer.parseInt(args[5]);
        var zone=BookingRules.ZONE;
        var clock=Clock.fixed(day.minusDays(3).atStartOfDay(zone).toInstant(),zone);
        var source=new DriverManagerDataSource("jdbc:postgresql://snapshot:5432/bestfit","bench",
            System.getenv("BENCHMARK_PASSWORD"));
        try (var conn=source.getConnection()) {
            conn.setTransactionIsolation(java.sql.Connection.TRANSACTION_REPEATABLE_READ);
            conn.setReadOnly(true);
            conn.setAutoCommit(false);
            var db=new JdbcTemplate(new SingleConnectionDataSource(conn,true));
            var service=new BookingService(db,null,new RepresentativeService(db),clock,Duration.ofHours(8),
                "http://localhost",false,false,MailConfiguration.Settings.OUTBOX);
            var classStudent=new User(1,"","",null,"STUDENT");
            var labStudent=new User(2,"","",null,"STUDENT");
            var fixedOrder=db.queryForList("""
                select id from rooms order by floor_no asc nulls last,building asc nulls last,name asc,id asc
                """,Long.class);
            var requestDays=new ArrayList<LocalDate>();
            for (int i=0;i<days;i++) if (day.plusDays(i).getDayOfWeek()!=DayOfWeek.SUNDAY) requestDays.add(day.plusDays(i));
            if (requestDays.isEmpty()) throw new IllegalArgumentException("No operating day in the benchmark window.");
            var warmed=generate(new Random(seed ^ 0x9E3779B97F4A7C15L),requestDays,warmup);
            var measured=generate(new Random(seed),requestDays,count);
            for (var r:warmed) {
                var sample=run(service,r,classStudent,labStudent,r.id()%2==0);
                firstFit(sample.first(),fixedOrder);
                bestFit(sample.best());
            }
            System.out.println("request_id,round,start_at,end_at,attendees,representative_type,covered,eligible,first_id,first_capacity,best_id,best_capacity,filter_query_ns,first_select_ns,recommend_query_ns,best_select_ns");
            for (int round=1;round<=rounds;round++) {
                // Shuffle execution order without changing which requests are measured.
                var order=new ArrayList<>(measured);
                Collections.shuffle(order,new Random(seed+round));
                for (var r:order) {
                    var s=run(service,r,classStudent,labStudent,(r.id()+round)%2==0);
                    long start=System.nanoTime();
                    var first=firstFit(s.first(),fixedOrder);
                    long firstNs=System.nanoTime()-start;
                    start=System.nanoTime();
                    var best=bestFit(s.best());
                    long bestNs=System.nanoTime()-start;
                    var eligible=new HashSet<Long>();
                    int lowest=Integer.MAX_VALUE;
                    for (var item:s.first()) if (Boolean.TRUE.equals(item.get("available"))) {
                        eligible.add(Db.id(item,"id"));lowest=Math.min(lowest,capacity(item));
                    }
                    var inRecommend=new HashSet<Long>();
                    for (var item:s.best()) {
                        inRecommend.add(Db.id(item,"id"));
                        if (!Boolean.TRUE.equals(item.get("available")) ||
                            Boolean.TRUE.equals(item.get("recommended"))!=(capacity(item)==lowest))
                            throw new IllegalStateException("Invalid recommendation flags on request "+r.id());
                    }
                    var topCapacityIds=new HashSet<Long>();
                    for (var item:s.best()) if (capacity(item)==lowest) topCapacityIds.add(Db.id(item,"id"));
                    Long expectedBest=fixedOrder.stream().filter(topCapacityIds::contains).findFirst().orElse(null);
                    if (!Objects.equals(expectedBest,best==null ? null : Db.id(best,"id")) || !inRecommend.equals(eligible) || inRecommend.size()!=s.best().size() ||
                        ((best==null)!=(first==null)) || (best!=null &&
                        (!Boolean.TRUE.equals(best.get("recommended")) || capacity(best)<r.size() ||
                            capacity(first)<r.size())))
                        throw new IllegalStateException("Mismatched eligibility or invalid room on request "+r.id());
                    boolean covered=Boolean.TRUE.equals(db.queryForObject("""
                        select exists(select from academic_timetable_coverage where first_day<=? and last_day>=?)
                        """,Boolean.class,r.start().atZone(zone).toLocalDate(),r.end().atZone(zone).toLocalDate()));
                    System.out.printf(Locale.ROOT,"%d,%d,%s,%s,%d,%s,%s,%d,%s,%s,%d,%d,%d,%d%n",
                        r.id(),round,r.start(),r.end(),r.size(),r.type(),covered,eligible.size(),
                        fields(first),fields(best),s.filterNs(),firstNs,s.facadeNs(),bestNs);
                }
            }
            conn.rollback();
        }
    }

    private static Map<String,Object> firstFit(List<Map<String,Object>> candidates,List<Long> fixedOrder) {
        var available=new HashMap<Long,Map<String,Object>>();
        for (var room:candidates) if (Boolean.TRUE.equals(room.get("available")))
            available.put(Db.id(room,"id"),room);
        for (Long id:fixedOrder) {
            var room=available.get(id);
            if (room!=null) return room;
        }
        return null;
    }

    private static Map<String,Object> bestFit(List<Map<String,Object>> recommendations) {
        return recommendations.isEmpty() ? null : recommendations.getFirst();
    }

    private static int capacity(Map<String,Object> room) { return ((Number)room.get("capacity")).intValue(); }

    private static String fields(Map<String,Object> room) {
        return room==null ? "," : Db.id(room,"id")+","+capacity(room);
    }

    private static Sample run(BookingService service,Request r,User classStudent,User labStudent,boolean bestFirst) {
        var user="OTHER".equals(r.type()) ? labStudent : classStudent;
        long start=System.nanoTime();
        var a=service.rooms(user,r.start(),r.end(),r.size(),null,BookingMode.SINGLE_DAY,bestFirst,r.type());
        long first=System.nanoTime()-start;
        start=System.nanoTime();
        var b=service.rooms(user,r.start(),r.end(),r.size(),null,BookingMode.SINGLE_DAY,!bestFirst,r.type());
        long second=System.nanoTime()-start;
        return bestFirst ? new Sample(b,a,second,first) : new Sample(a,b,first,second);
    }

    private static List<Request> generate(Random random,List<LocalDate> days,int count) {
        var results=new ArrayList<Request>();
        for (int i=1;i<=count;i++) {
            int group=random.nextInt(100);
            int min=group<35?10:group<65?31:group<85?61:group<95?101:161;
            int max=group<35?30:group<65?60:group<85?100:group<95?160:260;
            int size=random.nextInt(min,max+1);
            int type=random.nextInt(100);
            int duration=random.nextInt(2,7);
            var day=days.get(random.nextInt(days.size()));
            var start=day.atTime(7,0).plusMinutes(30L*random.nextInt(25-duration)).atZone(BookingRules.ZONE).toInstant();
            results.add(new Request(i,start,start.plusSeconds(1800L*duration),size,type<55?"CLASS":type<80?"CLUB":"OTHER"));
        }
        return results;
    }

    private BestFitExperiment() {}
}
