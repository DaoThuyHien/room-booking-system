package vn.edu.uet.booking;

import java.sql.*;
import java.time.*;
import java.util.*;
import org.springframework.jdbc.core.RowMapper;

public final class Db {
    private Db() {}
    public static final RowMapper<Map<String,Object>> MAP = (rs,row) -> {
        Map<String,Object> m = new LinkedHashMap<>();
        ResultSetMetaData md=rs.getMetaData();
        for(int i=1;i<=md.getColumnCount();i++) {
            String k=md.getColumnLabel(i);
            StringBuilder camel=new StringBuilder(); boolean upper=false;
            for(char c:k.toCharArray()) { if(c=='_') upper=true; else { camel.append(upper?Character.toUpperCase(c):c); upper=false; } }
            Object v=rs.getObject(i);
            if(v instanceof Timestamp t) v=t.toInstant();
            if(v instanceof OffsetDateTime t) v=t.toInstant();
            if(v instanceof java.sql.Array array) {
                try { v=array.getArray(); } finally { array.free(); }
            }
            m.put(camel.toString(),v);
        }
        return m;
    };
    public static long id(Map<String,Object> m,String key) { return ((Number)m.get(key)).longValue(); }
    public static Instant time(Map<String,Object> m,String key) { Object v=m.get(key); return v==null?null:(Instant)v; }
}
