package vn.edu.uet.booking;

public record User(long id, String email, String fullName, String userCode, String role) {
    public boolean is(String expected) { return role.equals(expected); }
    public void require(String expected) { if (!is(expected)) throw ApiException.forbidden(); }
}
